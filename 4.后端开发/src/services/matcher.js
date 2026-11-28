// 匹配引擎：参数硬匹配（一票否决）+ 五维加权评分（ENG-01/02/03）
const pool = require('../db');

/** 从字符串中解析数值：'±0.05mm'→0.05, '1,200,000 件'→1200000, '≥5000'→5000 */
function parseNumber(s) {
  if (s === null || s === undefined) return null;
  const m = String(s).replace(/[,，\s±≥≤<>]/g, '').match(/[\d.]+/);
  return m ? parseFloat(m[0]) : null;
}

/** 单项参数评估：返回 { pass, reason }。已知的量化参数按规则比对，未知参数默认通过 */
function evalParam(param, cap) {
  const name = String(param.param_name || '');
  const value = String(param.param_value ?? '');
  if (/材料/.test(name)) {
    const ok = cap.materials.some((m) => value.includes(m));
    return { pass: ok, reason: ok ? null : `材料「${value}」不在可加工材料范围` };
  }
  if (/工艺/.test(name)) {
    const ok = cap.crafts.some((c) => value.includes(c));
    return { pass: ok, reason: ok ? null : `工艺「${value}」不具备` };
  }
  if (/精度|公差/.test(name)) {
    const need = parseNumber(value), have = parseNumber(cap.precision_range);
    if (need === null || have === null) return { pass: true };
    const ok = have <= need; // 供应商精度能力数值越小越强
    return { pass: ok, reason: ok ? null : `精度不足：需求 ±${need}，能力 ±${have}` };
  }
  if (/产能/.test(name)) {
    const need = parseNumber(value), have = parseNumber(cap.monthly_capacity);
    if (need === null || have === null) return { pass: true };
    const ok = have >= need;
    return { pass: ok, reason: ok ? null : `月产能不足：需求 ${need}，能力 ${have}` };
  }
  return { pass: true };
}

/** 加载供应商能力集 */
async function loadCapability(profile) {
  const [mats] = await pool.query('SELECT material_name FROM profile_material WHERE profile_id = ?', [profile.id]);
  const [crafts] = await pool.query('SELECT craft_name FROM profile_craft WHERE profile_id = ?', [profile.id]);
  const [cats] = await pool.query('SELECT category_id FROM profile_category WHERE profile_id = ?', [profile.id]);
  const [certs] = await pool.query(
    "SELECT COUNT(*) AS c FROM certification WHERE enterprise_id = ? AND verify_status = 'verified' AND status = 'valid'",
    [profile.enterprise_id]
  );
  const [credit] = await pool.query('SELECT total_score FROM credit_score WHERE enterprise_id = ?', [profile.enterprise_id]);
  return {
    materials: mats.map((r) => r.material_name),
    crafts: crafts.map((r) => r.craft_name),
    categories: cats.map((r) => r.category_id),
    certCount: certs[0].c,
    creditScore: credit.length ? Number(credit[0].total_score) : 4.0,
    precision_range: profile.precision_range,
    monthly_capacity: profile.monthly_capacity,
  };
}

/**
 * 对需求单执行匹配，生成候选池（写入 match_candidate）
 * 返回 { pool: [...], excluded: [{supplier, reason}] }
 */
async function matchRfq(rfq, params) {
  const [cfgRows] = await pool.query("SELECT * FROM match_rule_config WHERE category_id IS NULL AND status='active' LIMIT 1");
  const cfg = cfgRows[0] || { weight_param: 0.4, weight_craft: 0.2, weight_capacity: 0.15, weight_cert: 0.15, weight_credit: 0.1, push_threshold: 60, pool_min: 8, pool_max: 15 };

  const [suppliers] = await pool.query(
    `SELECT sp.*, e.name AS ent_name, e.trust_level
       FROM supplier_profile sp
       JOIN enterprise e ON e.id = sp.enterprise_id
      WHERE sp.status = 'active' AND sp.completeness >= 80
        AND e.is_supplier = 1 AND e.status = 'normal' AND e.id <> ?`,
    [rfq.enterprise_id]
  );

  const poolList = [];
  const excluded = [];

  for (const sp of suppliers) {
    const cap = await loadCapability(sp);

    // ---- 硬匹配（一票否决） ----
    const fails = [];
    if (rfq.cat1_id && cap.categories.length && !cap.categories.includes(rfq.cat1_id)) {
      fails.push('主营类目不匹配');
    }
    const hardParams = params.filter((p) => p.is_hard);
    for (const hp of hardParams) {
      const r = evalParam(hp, cap);
      if (!r.pass) fails.push(r.reason);
    }
    // 批量需求 vs 月产能（隐性硬条件）
    const capNum = parseNumber(cap.monthly_capacity);
    if (capNum !== null && rfq.batch_qty && capNum < rfq.batch_qty) {
      fails.push(`月产能 ${capNum} 低于批量需求 ${rfq.batch_qty}`);
    }
    if (fails.length) {
      excluded.push({ supplierId: sp.enterprise_id, supplier: sp.ent_name, reason: fails.join('；') });
      continue;
    }

    // ---- 五维加权评分 ----
    const softParams = params.filter((p) => !p.is_hard);
    const softPass = softParams.filter((p) => evalParam(p, cap).pass).length;
    const paramFit = params.length ? (hardParams.length + softPass) / params.length : 1;
    const sParam = cfg.weight_param * 100 * paramFit;

    const matHit = cap.materials.length ? 1 : 0.5;
    const craftHit = cap.crafts.length ? 1 : 0.5;
    const sCraft = cfg.weight_craft * 100 * ((matHit + craftHit) / 2);

    const ratio = capNum && rfq.batch_qty ? capNum / rfq.batch_qty : 1;
    const capScore = ratio >= 2 ? 1 : ratio >= 1 ? 0.7 + 0.3 * (ratio - 1) : 0;
    const sCap = cfg.weight_capacity * 100 * capScore;

    const sCert = cfg.weight_cert * 100 * Math.min(1, cap.certCount / 3);
    const sCredit = cfg.weight_credit * 100 * (cap.creditScore / 5);

    const score = Math.round((sParam + sCraft + sCap + sCert + sCredit) * 100) / 100;
    if (score < Number(cfg.push_threshold)) {
      excluded.push({ supplierId: sp.enterprise_id, supplier: sp.ent_name, reason: `匹配度 ${score} 低于推送阈值 ${cfg.push_threshold}` });
      continue;
    }
    poolList.push({
      supplierId: sp.enterprise_id,
      supplier: sp.ent_name,
      trustLevel: sp.trust_level,
      score,
      detail: { 参数契合: +sParam.toFixed(1), 工艺材料: +sCraft.toFixed(1), 产能交期: +sCap.toFixed(1), 认证经验: +sCert.toFixed(1), 信誉响应: +sCredit.toFixed(1) },
      matchPoints: `材料/工艺匹配；精度 ${cap.precision_range || '—'} 满足要求；月产能 ${cap.monthly_capacity || '—'}`,
    });
  }

  poolList.sort((a, b) => b.score - a.score);
  const top = poolList.slice(0, Number(cfg.pool_max));

  // 写入候选池（推送 + 72 小时应标时限）
  const deadline = new Date(Date.now() + 72 * 3600 * 1000);
  for (let i = 0; i < top.length; i++) {
    const c = top[i];
    await pool.query(
      `INSERT INTO match_candidate
        (rfq_id, supplier_enterprise_id, hard_match_pass, match_score, score_detail_json, match_points, rank_no, status, pushed_at, bid_deadline)
       VALUES (?,?,1,?,?,?,?,'pushed',NOW(),?)
       ON DUPLICATE KEY UPDATE match_score = VALUES(match_score), rank_no = VALUES(rank_no)`,
      [rfq.id, c.supplierId, c.score, JSON.stringify(c.detail), c.matchPoints, i + 1, deadline]
    );
  }
  return { pool: top, excluded };
}

module.exports = { matchRfq, evalParam, parseNumber };
