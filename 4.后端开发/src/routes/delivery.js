// 交付路由：供应商按批次登记实际交付日期（自动判定）/ 采购商确认（计入准时率）
const express = require('express');
const pool = require('../db');
const { authRequired } = require('../middleware/auth');

const router = express.Router();

async function loadBatch(batchId) {
  const [rows] = await pool.query(
    `SELECT b.*, r.enterprise_id AS buyer_enterprise_id, r.status AS rfq_status,
            a.supplier_enterprise_id AS awarded_supplier
       FROM rfq_delivery_batch b
       JOIN rfq r ON r.id = b.rfq_id
       LEFT JOIN award_record a ON a.rfq_id = b.rfq_id
      WHERE b.id = ?`,
    [batchId]
  );
  return rows[0] || null;
}

/** 判定：实际 vs 要求交货日期 → 提前/准时/延迟（按批次独立，PRD 规则 10） */
function judge(requiredDate, actualDate) {
  const req = new Date(requiredDate), act = new Date(actualDate);
  const diff = Math.round((req - act) / 86400000);
  if (diff > 0) return { result: 'early', diff };
  if (diff === 0) return { result: 'ontime', diff: 0 };
  return { result: 'late', diff };
}

// POST /api/delivery/:batchId/register  供应商登记实际交付日期（SUP-16）
router.post('/:batchId/register', authRequired, async (req, res) => {
  const batch = await loadBatch(req.params.batchId);
  if (!batch) return res.status(404).json({ code: 404, message: '交付批次不存在' });
  if (batch.rfq_status !== 'awarded') return res.status(400).json({ code: 400, message: '需求单未定标，不能登记交付' });
  if (batch.awarded_supplier !== req.user.enterpriseId) return res.status(403).json({ code: 403, message: '仅中标的供应商可登记交付' });
  if (batch.status !== 'pending') return res.status(409).json({ code: 409, message: '该批次已登记，如需修改请走异议申诉通道' });

  const { actualDate, evidenceUrl } = req.body || {};
  if (!actualDate) return res.status(400).json({ code: 400, message: '请填写实际交付日期' });
  const j = judge(batch.required_date, actualDate);

  await pool.query(
    `UPDATE rfq_delivery_batch
        SET actual_date = ?, evidence_url = ?, registered_by = ?, registered_at = NOW(),
            judge_result = ?, judge_diff_days = ?, status = 'delivered'
      WHERE id = ?`,
    [actualDate, evidenceUrl || null, req.user.userId, j.result, j.diff, batch.id]
  );
  const label = j.result === 'early' ? `提前 ${j.diff} 天` : j.result === 'ontime' ? '准时' : `延迟 ${-j.diff} 天`;
  return res.json({ code: 0, message: `批次 ${batch.batch_no} 交付已登记，系统判定：${label}（待采购商确认后生效）`, data: { judge: j.result, diffDays: j.diff } });
});

// POST /api/delivery/:batchId/confirm  采购商确认（生效并计入供应商准时率，BUY-18）
router.post('/:batchId/confirm', authRequired, async (req, res) => {
  const batch = await loadBatch(req.params.batchId);
  if (!batch) return res.status(404).json({ code: 404, message: '交付批次不存在' });
  if (batch.buyer_enterprise_id !== req.user.enterpriseId) return res.status(403).json({ code: 403, message: '仅本单采购商可确认交付' });
  if (batch.status !== 'delivered') return res.status(409).json({ code: 409, message: '该批次尚未登记交付或已确认' });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      "UPDATE rfq_delivery_batch SET buyer_confirm_status = 'confirmed', confirmed_by = ?, confirmed_at = NOW(), status = 'confirmed' WHERE id = ?",
      [req.user.userId, batch.id]
    );
    // 计入供应商履约档案（credit_score 按批次统计）
    const sup = batch.awarded_supplier;
    const col = batch.judge_result === 'early' ? 'batch_early' : batch.judge_result === 'ontime' ? 'batch_ontime' : 'batch_late';
    await conn.query('INSERT INTO credit_score (enterprise_id) VALUES (?) ON DUPLICATE KEY UPDATE enterprise_id = enterprise_id', [sup]);
    await conn.query(`UPDATE credit_score SET ${col} = ${col} + 1 WHERE enterprise_id = ?`, [sup]);
    await conn.query(
      `UPDATE credit_score SET ontime_rate = ROUND((batch_early + batch_ontime) / (batch_early + batch_ontime + batch_late) * 100, 2)
        WHERE enterprise_id = ?`,
      [sup]
    );
    await conn.commit();
    return res.json({ code: 0, message: '交付已确认生效，已计入供应商交付准时率（按批次统计）' });
  } catch (e) {
    await conn.rollback();
    return res.status(500).json({ code: 500, message: '确认失败：' + e.message });
  } finally {
    conn.release();
  }
});

module.exports = router;
