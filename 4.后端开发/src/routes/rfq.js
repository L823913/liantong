// 需求单路由：创建（触发匹配）/ 我的需求单 / 候选池 / 入围 / 方案对比 / 定标
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');
const { authRequired } = require('../middleware/auth');
const { matchRfq } = require('../services/matcher');

const router = express.Router();

/** 校验当前用户是需求单归属企业的成员 */
async function ownedRfq(req, res) {
  const [rows] = await pool.query('SELECT * FROM rfq WHERE id = ?', [req.params.id]);
  if (!rows.length) { res.status(404).json({ code: 404, message: '需求单不存在' }); return null; }
  if (rows[0].enterprise_id !== req.user.enterpriseId) {
    res.status(403).json({ code: 403, message: '无权访问该需求单（报价与方案仅本单采购商可见）' });
    return null;
  }
  return rows[0];
}

// ============================================================================
// POST /api/rfq  创建需求单并触发智能匹配
// body: { title, cat1Id, cat2Id, cat3Id, catCustom, techNote, sampleQty, batchQty,
//         targetPrice, payMethod, receiveAddress,
//         params: [{name, value, unit, isHard}], batches: [{batchNo, quantity, requiredDate}] }
// ============================================================================
router.post('/', authRequired, async (req, res) => {
  const b = req.body || {};
  // 必填校验（PRD BUY-05：批量需求量与要求交货日期必填）
  if (!b.title || !String(b.title).trim()) return res.status(400).json({ code: 400, message: '请填写需求标题' });
  if (!b.batchQty || Number(b.batchQty) <= 0) return res.status(400).json({ code: 400, message: '批量需求量为必填项' });
  if (!Array.isArray(b.batches) || b.batches.length === 0 || b.batches.some((x) => !x.requiredDate)) {
    return res.status(400).json({ code: 400, message: '要求交货日期为必填项（可按批次设置）' });
  }
  const params = Array.isArray(b.params) ? b.params : [];

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [r] = await conn.query(
      `INSERT INTO rfq (rfq_no, enterprise_id, creator_id, title, cat1_id, cat2_id, cat3_id, cat_custom,
                        tech_note, sample_qty, batch_qty, target_price, has_target_price, pay_method,
                        receive_address, status, valid_until, submitted_at)
       VALUES ('TMP',?,?,?,?,?,?,?,?,?,?,?,?,?,?,'matching', DATE_ADD(NOW(), INTERVAL 14 DAY), NOW())`,
      [req.user.enterpriseId, req.user.userId, b.title.trim(), b.cat1Id || null, b.cat2Id || null, b.cat3Id || null,
       b.catCustom || null, b.techNote || null, b.sampleQty || null, b.batchQty,
       b.targetPrice || null, b.targetPrice ? 1 : 0, b.payMethod || null, b.receiveAddress || null]
    );
    const rfqId = r.insertId;
    const rfqNo = `RFQ-${new Date().getFullYear()}-${String(rfqId).padStart(4, '0')}`;
    await conn.query('UPDATE rfq SET rfq_no = ? WHERE id = ?', [rfqNo, rfqId]);

    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      await conn.query(
        'INSERT INTO rfq_param (rfq_id, param_name, param_value, unit, is_hard, sort) VALUES (?,?,?,?,?,?)',
        [rfqId, p.name, String(p.value), p.unit || null, p.isHard ? 1 : 0, i]
      );
    }
    for (let i = 0; i < b.batches.length; i++) {
      const bt = b.batches[i];
      await conn.query(
        'INSERT INTO rfq_delivery_batch (rfq_id, batch_no, quantity, required_date) VALUES (?,?,?,?)',
        [rfqId, bt.batchNo || i + 1, bt.quantity || b.batchQty, bt.requiredDate]
      );
    }
    await conn.commit();

    // 触发匹配引擎
    const rfq = { id: rfqId, enterprise_id: req.user.enterpriseId, cat1_id: b.cat1Id || null, batch_qty: b.batchQty };
    const { pool: poolList, excluded } = await matchRfq(
      rfq,
      params.map((p) => ({ param_name: p.name, param_value: p.value, is_hard: p.isHard ? 1 : 0 }))
    );

    return res.json({
      code: 0,
      message: `需求单已提交：硬匹配完成，候选池 ${poolList.length} 家已生成并推送`,
      data: { rfqId, rfqNo, candidateCount: poolList.length, pool: poolList, excluded },
    });
  } catch (e) {
    await conn.rollback();
    console.error('创建需求单失败：', e);
    return res.status(500).json({ code: 500, message: '创建失败：' + e.message });
  } finally {
    conn.release();
  }
});

// GET /api/rfq/my  我的需求单列表
router.get('/my', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, rfq_no, title, batch_qty, status, valid_until, created_at FROM rfq WHERE enterprise_id = ? ORDER BY id DESC',
    [req.user.enterpriseId]
  );
  return res.json({ code: 0, data: rows });
});

// GET /api/rfq/:id/candidates  候选池（仅本单采购商；含报价 —— 报价仅采购商可见）
router.get('/:id/candidates', authRequired, async (req, res) => {
  const rfq = await ownedRfq(req, res);
  if (!rfq) return;
  const [rows] = await pool.query(
    `SELECT c.id AS candidate_id, c.supplier_enterprise_id, e.name AS supplier, e.trust_level,
            c.match_score, c.score_detail_json, c.match_points, c.rank_no, c.status,
            c.shortlisted, c.bid_deadline, c.decline_reason,
            b.id AS bid_id, b.current_version, b.is_locked, b.lock_reason, b.status AS bid_status
       FROM match_candidate c
       JOIN enterprise e ON e.id = c.supplier_enterprise_id
       LEFT JOIN bid b ON b.candidate_id = c.id
      WHERE c.rfq_id = ?
      ORDER BY c.rank_no ASC`,
    [rfq.id]
  );
  // 采购商可见报价（阶梯价）
  for (const r of rows) {
    if (r.bid_id) {
      const [tiers] = await pool.query('SELECT min_qty, price, tax_included FROM bid_price_tier WHERE bid_id = ? ORDER BY min_qty', [r.bid_id]);
      r.price_tiers = tiers;
    }
  }
  return res.json({ code: 0, data: rows });
});

// POST /api/rfq/:id/shortlist  入围（确认候选 → 报价锁定，PRD 规则 8）
router.post('/:id/shortlist', authRequired, async (req, res) => {
  const rfq = await ownedRfq(req, res);
  if (!rfq) return;
  const { supplierId } = req.body || {};
  const [c] = await pool.query('SELECT * FROM match_candidate WHERE rfq_id = ? AND supplier_enterprise_id = ?', [rfq.id, supplierId]);
  if (!c.length) return res.status(404).json({ code: 404, message: '该供应商不在候选池中' });
  await pool.query('UPDATE match_candidate SET shortlisted = 1, shortlisted_at = NOW() WHERE id = ?', [c[0].id]);
  // 锁定其应标报价
  await pool.query(
    "UPDATE bid SET is_locked = 1, lock_reason = 'shortlist', locked_at = NOW() WHERE candidate_id = ? AND is_locked = 0",
    [c[0].id]
  );
  return res.json({ code: 0, message: '已入围 shortlist：该供应商报价与方案已锁定，图纸权限已解锁' });
});

// GET /api/rfq/:id/compare?ids=1,2  方案对比（仅显示勾选的企业）
router.get('/:id/compare', authRequired, async (req, res) => {
  const rfq = await ownedRfq(req, res);
  if (!rfq) return;
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean);
  if (ids.length < 1) return res.status(400).json({ code: 400, message: '请先勾选要对比的供应商' });
  const [params] = await pool.query('SELECT id, param_name, param_value, unit, is_hard FROM rfq_param WHERE rfq_id = ? ORDER BY sort', [rfq.id]);
  const result = [];
  for (const sid of ids) {
    const [c] = await pool.query(
      `SELECT c.*, e.name AS supplier, e.trust_level FROM match_candidate c JOIN enterprise e ON e.id = c.supplier_enterprise_id
        WHERE c.rfq_id = ? AND c.supplier_enterprise_id = ?`, [rfq.id, sid]);
    if (!c.length) continue;
    const [bid] = await pool.query('SELECT * FROM bid WHERE candidate_id = ?', [c[0].id]);
    let tiers = [], responses = [];
    if (bid.length) {
      [tiers] = await pool.query('SELECT min_qty, price, tax_included FROM bid_price_tier WHERE bid_id = ? ORDER BY min_qty', [bid[0].id]);
      [responses] = await pool.query('SELECT rfq_param_id, response, response_value, deviation_note FROM bid_param_response WHERE bid_id = ?', [bid[0].id]);
    }
    const [credit] = await pool.query('SELECT total_score, ontime_rate FROM credit_score WHERE enterprise_id = ?', [sid]);
    result.push({ supplierId: sid, supplier: c[0].supplier, trustLevel: c[0].trust_level, matchScore: c[0].match_score, bid: bid[0] || null, tiers, responses, credit: credit[0] || null });
  }
  return res.json({ code: 0, data: { params, suppliers: result } });
});

// ============================================================================
// POST /api/rfq/:id/award  定标（PRD 规则 9：不可篡改版定标记录）
// body: { supplierId }
// ============================================================================
router.post('/:id/award', authRequired, async (req, res) => {
  const rfq = await ownedRfq(req, res);
  if (!rfq) return;
  if (rfq.status === 'awarded') return res.status(409).json({ code: 409, message: '该需求单已定标，定标记录不可篡改' });
  const { supplierId } = req.body || {};
  const [c] = await pool.query('SELECT * FROM match_candidate WHERE rfq_id = ? AND supplier_enterprise_id = ?', [rfq.id, supplierId]);
  if (!c.length) return res.status(404).json({ code: 404, message: '该供应商不在候选池中' });
  const [bid] = await pool.query('SELECT * FROM bid WHERE candidate_id = ?', [c[0].id]);
  if (!bid.length) return res.status(400).json({ code: 400, message: '该供应商尚未提交应标方案，无法定标' });

  const [tiers] = await pool.query('SELECT min_qty, price, tax_included FROM bid_price_tier WHERE bid_id = ? ORDER BY min_qty', [bid[0].id]);
  const fitTier = [...tiers].reverse().find((t) => rfq.batch_qty >= t.min_qty) || tiers[0];
  const [responses] = await pool.query('SELECT rfq_param_id, response, response_value, deviation_note FROM bid_param_response WHERE bid_id = ?', [bid[0].id]);

  const snapshot = {
    bid: { id: bid[0].id, version: bid[0].current_version, techSolution: bid[0].tech_solution, deliveryPromise: bid[0].delivery_promise, payMethod: bid[0].pay_method },
    tiers, responses, awardedAt: new Date().toISOString(),
  };
  const hash = crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO award_record (rfq_id, supplier_enterprise_id, bid_id, final_price, final_qty, bid_snapshot_json, decided_by, decided_at, record_hash, contact_unlocked)
       VALUES (?,?,?,?,?,?,?,NOW(),?,1)`,
      [rfq.id, supplierId, bid[0].id, fitTier ? fitTier.price : 0, rfq.batch_qty, JSON.stringify(snapshot), req.user.userId, hash]
    );
    await conn.query("UPDATE rfq SET status = 'awarded', close_reason = 'success' WHERE id = ?", [rfq.id]);
    await conn.query("UPDATE bid SET status = 'awarded' WHERE id = ?", [bid[0].id]);
    await conn.commit();
    return res.json({
      code: 0,
      message: '定标成功：已生成不可篡改的定标记录（供应商 + 成交价 + 方案快照 + 决策人 + 哈希）',
      data: { supplierId, finalPrice: fitTier ? fitTier.price : 0, finalQty: rfq.batch_qty, recordHash: hash },
    });
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ code: 409, message: '该需求单已定标' });
    return res.status(500).json({ code: 500, message: '定标失败：' + e.message });
  } finally {
    conn.release();
  }
});

// GET /api/rfq/:id/award  查看定标记录（采购档案追溯）
router.get('/:id/award', authRequired, async (req, res) => {
  const rfq = await ownedRfq(req, res);
  if (!rfq) return;
  const [rows] = await pool.query(
    `SELECT a.*, e.name AS supplier FROM award_record a JOIN enterprise e ON e.id = a.supplier_enterprise_id WHERE a.rfq_id = ?`,
    [rfq.id]
  );
  if (!rows.length) return res.status(404).json({ code: 404, message: '该需求单尚未定标' });
  return res.json({ code: 0, data: rows[0] });
});

module.exports = router;
