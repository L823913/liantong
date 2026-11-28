// 应标路由：推送列表 / 提交与修改（版本留痕）/ 锁定规则 / 报价保密 / 放弃反馈
const express = require('express');
const pool = require('../db');
const { authRequired } = require('../middleware/auth');

const router = express.Router();

/** 锁定检查：入围锁定 或 截止前 8 小时统一锁定（PRD 规则 8） */
function lockState(candidate, bid) {
  if (candidate.shortlisted || (bid && bid.is_locked)) {
    return { locked: true, reason: 'shortlist', message: '已被采购商确认为候选（shortlist），报价与方案已锁定，不可修改' };
  }
  if (candidate.bid_deadline) {
    const lockFrom = new Date(candidate.bid_deadline).getTime() - 8 * 3600 * 1000;
    if (Date.now() >= lockFrom) {
      return { locked: true, reason: 'deadline', message: '应标截止前 8 小时起所有报价统一锁定，不可修改' };
    }
  }
  return { locked: false };
}

// GET /api/bid/pushes  供应商的匹配推送列表（SUP-10）
router.get('/pushes', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT c.id AS candidate_id, c.match_score, c.match_points, c.status, c.shortlisted, c.bid_deadline,
            r.id AS rfq_id, r.rfq_no, r.title, r.batch_qty, r.has_target_price, e.name AS buyer
       FROM match_candidate c
       JOIN rfq r ON r.id = c.rfq_id
       JOIN enterprise e ON e.id = r.enterprise_id
      WHERE c.supplier_enterprise_id = ?
      ORDER BY c.pushed_at DESC`,
    [req.user.enterpriseId]
  );
  return res.json({ code: 0, data: rows });
});

// ============================================================================
// POST /api/bid/:candidateId/submit  提交/修改应标方案
// body: { techSolution, deliveryPromise, payMethod, capacityCommit,
//         responses: [{rfqParamId, response:'satisfy'|'deviate', value, note}],
//         tiers: [{minQty, price, taxIncluded}] }
// 规则：报价仅本单采购商可见；入围前可任意修改（版本留痕）；入围/截止前8小时锁定
// ============================================================================
router.post('/:candidateId/submit', authRequired, async (req, res) => {
  const [cRows] = await pool.query('SELECT * FROM match_candidate WHERE id = ?', [req.params.candidateId]);
  if (!cRows.length) return res.status(404).json({ code: 404, message: '推送记录不存在' });
  const candidate = cRows[0];
  if (candidate.supplier_enterprise_id !== req.user.enterpriseId) {
    return res.status(403).json({ code: 403, message: '只能操作本企业的应标' });
  }
  if (candidate.status === 'declined') return res.status(409).json({ code: 409, message: '已放弃该需求，如需应标请联系平台' });

  const [bRows] = await pool.query('SELECT * FROM bid WHERE candidate_id = ?', [candidate.id]);
  const bid = bRows[0] || null;
  const lock = lockState(candidate, bid);
  if (lock.locked) return res.status(409).json({ code: 409, message: lock.message, data: { lockReason: lock.reason } });

  const b = req.body || {};
  const tiers = Array.isArray(b.tiers) ? b.tiers : [];
  const responses = Array.isArray(b.responses) ? b.responses : [];
  if (!tiers.length) return res.status(400).json({ code: 400, message: '请至少填写一档报价' });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    let bidId, version;
    const snapshotBase = { techSolution: b.techSolution || '', deliveryPromise: b.deliveryPromise || '', payMethod: b.payMethod || '', capacityCommit: b.capacityCommit || '', tiers, responses };

    if (!bid) {
      version = 1;
      const [r] = await conn.query(
        `INSERT INTO bid (candidate_id, rfq_id, supplier_enterprise_id, tech_solution, delivery_promise, pay_method, capacity_commit, current_version, status, submitted_at)
         VALUES (?,?,?,?,?,?,?,1,'submitted',NOW())`,
        [candidate.id, candidate.rfq_id, req.user.enterpriseId, b.techSolution || null, b.deliveryPromise || null, b.payMethod || null, b.capacityCommit || null]
      );
      bidId = r.insertId;
    } else {
      bidId = bid.id;
      version = bid.current_version + 1;
      await conn.query(
        'UPDATE bid SET tech_solution=?, delivery_promise=?, pay_method=?, capacity_commit=?, current_version=?, submitted_at=NOW() WHERE id=?',
        [b.techSolution || null, b.deliveryPromise || null, b.payMethod || null, b.capacityCommit || null, version, bidId]
      );
      await conn.query('DELETE FROM bid_price_tier WHERE bid_id = ?', [bidId]);
      await conn.query('DELETE FROM bid_param_response WHERE bid_id = ?', [bidId]);
    }

    for (const t of tiers) {
      await conn.query('INSERT INTO bid_price_tier (bid_id, min_qty, price, tax_included) VALUES (?,?,?,?)', [bidId, t.minQty, t.price, t.taxIncluded === false ? 0 : 1]);
    }
    for (const r of responses) {
      await conn.query('INSERT INTO bid_param_response (bid_id, rfq_param_id, response, response_value, deviation_note) VALUES (?,?,?,?,?)', [bidId, r.rfqParamId, r.response || 'satisfy', r.value || null, r.note || null]);
    }
    // 版本快照留痕（PRD 规则 8：保留全部历史版本）
    await conn.query(
      'INSERT INTO bid_version (bid_id, version_no, snapshot_json, change_note, created_by) VALUES (?,?,?,?,?)',
      [bidId, version, JSON.stringify({ version, ...snapshotBase }), b.changeNote || null, req.user.userId]
    );
    await conn.query("UPDATE match_candidate SET status = 'bidded' WHERE id = ?", [candidate.id]);
    await conn.commit();
    return res.json({
      code: 0,
      message: bid ? `应标方案已更新为 V${version}（历史版本已留档）` : '应标方案已提交（V1），报价仅该需求单采购商可见',
      data: { bidId, version },
    });
  } catch (e) {
    await conn.rollback();
    return res.status(500).json({ code: 500, message: '提交失败：' + e.message });
  } finally {
    conn.release();
  }
});

// POST /api/bid/:candidateId/decline  放弃应标（原因反哺匹配模型，SUP-12）
router.post('/:candidateId/decline', authRequired, async (req, res) => {
  const [cRows] = await pool.query('SELECT * FROM match_candidate WHERE id = ?', [req.params.candidateId]);
  if (!cRows.length) return res.status(404).json({ code: 404, message: '推送记录不存在' });
  if (cRows[0].supplier_enterprise_id !== req.user.enterpriseId) return res.status(403).json({ code: 403, message: '只能操作本企业的应标' });
  const reason = (req.body && req.body.reason) || '其他';
  await pool.query("UPDATE match_candidate SET status = 'declined', decline_reason = ?, declined_at = NOW() WHERE id = ?", [reason, req.params.candidateId]);
  return res.json({ code: 0, message: '已放弃该需求，原因已记录并反哺匹配模型' });
});

// GET /api/bid/:id  应标详情（报价保密：仅本单采购商 或 应标供应商本人可见）
router.get('/:id', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT b.*, r.enterprise_id AS buyer_enterprise_id, e.name AS supplier
       FROM bid b JOIN rfq r ON r.id = b.rfq_id JOIN enterprise e ON e.id = b.supplier_enterprise_id
      WHERE b.id = ?`,
    [req.params.id]
  );
  if (!rows.length) return res.status(404).json({ code: 404, message: '应标不存在' });
  const bid = rows[0];
  const isBuyer = bid.buyer_enterprise_id === req.user.enterpriseId;
  const isSupplier = bid.supplier_enterprise_id === req.user.enterpriseId;
  if (!isBuyer && !isSupplier) {
    return res.status(403).json({ code: 403, message: '报价与方案仅该需求单采购商可见（候选供应商之间互不可见）' });
  }
  const [tiers] = await pool.query('SELECT min_qty, price, tax_included FROM bid_price_tier WHERE bid_id = ? ORDER BY min_qty', [bid.id]);
  const [responses] = await pool.query('SELECT rfq_param_id, response, response_value, deviation_note FROM bid_param_response WHERE bid_id = ?', [bid.id]);
  const [versions] = await pool.query('SELECT version_no, change_note, created_at FROM bid_version WHERE bid_id = ? ORDER BY version_no', [bid.id]);
  return res.json({ code: 0, data: { ...bid, tiers, responses, versions } });
});

module.exports = router;
