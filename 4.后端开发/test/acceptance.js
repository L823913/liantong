// 链通 MVP 验收用例：按 PRD 5.2 业务规则逐条验证（真实后端 + MySQL + mock 数据）
// 运行前提：后端已启动（:3000），已执行 node src/seed-mock.js
const pool = require('../src/db');
const BASE = 'http://localhost:3000/api';

const results = [];
function check(rule, name, pass, detail = '') {
  results.push({ rule, name, pass, detail });
  console.log(`${pass ? '✅ PASS' : '❌ FAIL'}  [${rule}] ${name}${detail ? '  —— ' + detail : ''}`);
}
async function api(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  return { status: r.status, ...d };
}
const login = (enterpriseName, account, password) =>
  api('POST', '/auth/login', { enterpriseName, account, password });

async function main() {
  // ---------- 准备：登录各方 ----------
  const buyer = await login('苏州汇川精密电子有限公司', '13812345678', 'Hc@2026pass');
  const s1 = await login('苏州精连电子有限公司', '13700000001', 'Sup@2026pass');
  const s2 = await login('东莞联创精密五金', '13700000002', 'Sup@2026pass');
  const s3 = await login('宁波海川机械有限公司', '13700000003', 'Sup@2026pass');
  const T = { buyer: buyer.data.token, s1: s1.data.token, s2: s2.data.token, s3: s3.data.token };
  check('准备', '四方登录（采购商 + 3 家 mock 供应商）', !!(T.buyer && T.s1 && T.s2 && T.s3));

  // ---------- R1 注册审批制（规则：防外部自由注册） ----------
  const newAccount = '137' + String(Date.now()).slice(-8); // 随机账户，保证可重复执行
  const reg = await api('POST', '/auth/register', { enterpriseName: '苏州精连电子有限公司', realName: '测试员', department: '销售部', position: '专员', account: newAccount, password: 'Test@2026x' });
  const loginPending = await login('苏州精连电子有限公司', newAccount, 'Test@2026x');
  check('准入', '非首位成员注册后登录被拦截（待审批）', reg.status === 200 && reg.data.needApproval === true && loginPending.status === 403, loginPending.message);
  const approve = await api('POST', '/auth/approve', { userId: reg.data.userId, action: 'approve' }, T.s1);
  const loginAfter = await login('苏州精连电子有限公司', newAccount, 'Test@2026x');
  check('准入', '管理员审批后可登录', approve.status === 200 && loginAfter.status === 200);

  // ---------- R2 需求单必填校验（BUY-05） ----------
  const badRfq = await api('POST', '/rfq', { title: '缺批量', params: [], batches: [{ requiredDate: '2026-12-20' }] }, T.buyer);
  check('BUY-05', '批量需求量必填校验', badRfq.status === 400);
  const badRfq2 = await api('POST', '/rfq', { title: '缺交期', batchQty: 50000, params: [], batches: [] }, T.buyer);
  check('BUY-05', '要求交货日期必填校验', badRfq2.status === 400);

  // ---------- R3+R4 硬匹配一票否决 + 评分排序（ENG-01/02/03） ----------
  const rfq1 = await api('POST', '/rfq', {
    title: '高速板对板连接器定制', cat1Id: 1, batchQty: 50000, sampleQty: 100,
    targetPrice: 2.8, payMethod: '30% 预付 + 70% 发货前', receiveAddress: '江苏省苏州市工业园区',
    techNote: '5G 基站 AAU 内部互连，需评估振动工况。',
    params: [
      { name: '材料要求', value: 'PA66', unit: '', isHard: true },
      { name: '精度要求', value: '±0.05', unit: 'mm', isHard: true },
      { name: '插拔寿命', value: '≥5000', unit: '次', isHard: true },
      { name: '接触电阻', value: '≤30', unit: 'mΩ', isHard: false },
    ],
    batches: [
      { batchNo: 1, quantity: 20000, requiredDate: '2026-12-20' },
      { batchNo: 2, quantity: 20000, requiredDate: '2026-12-28' },
      { batchNo: 3, quantity: 10000, requiredDate: '2027-01-05' },
    ],
  }, T.buyer);
  const d1 = rfq1.data;
  const poolNames = d1.pool.map((x) => x.supplier);
  const s3Excluded = d1.excluded.find((x) => x.supplier.includes('海川'));
  check('ENG-01', '硬匹配一票否决：精度 ±0.08 的宁波海川被排除', rfq1.status === 200 && !poolNames.some((n) => n.includes('海川')) && !!s3Excluded, s3Excluded && s3Excluded.reason);
  check('ENG-03', '候选池生成并推送（S1 精连 + S2 联创）', poolNames.length === 2 && poolNames.some((n) => n.includes('精连')) && poolNames.some((n) => n.includes('联创')), `候选 ${poolNames.length} 家`);
  const s1Score = d1.pool.find((x) => x.supplier.includes('精连'));
  const s2Score = d1.pool.find((x) => x.supplier.includes('联创'));
  check('ENG-02', '五维评分排序：精连(3认证) > 联创(2认证)，且 ≥ 阈值 60', s1Score.score > s2Score.score && s2Score.score >= 60, `S1=${s1Score.score} S2=${s2Score.score}`);

  // 取候选 ID
  const cands = await api('GET', `/rfq/${d1.rfqId}/candidates`, null, T.buyer);
  const c1 = cands.data.find((x) => x.supplier.includes('精连'));
  const c2 = cands.data.find((x) => x.supplier.includes('联创'));

  // ---------- R5 供应商推送可见（SUP-10） ----------
  const pushes = await api('GET', '/bid/pushes', null, T.s1);
  check('SUP-10', '供应商收到匹配推送（含匹配点说明与截止时间）', pushes.data.some((p) => p.rfq_id === d1.rfqId && p.match_points));

  // ---------- R6 报价保密（规则 7） ----------
  const bidS1 = await api('POST', `/bid/${c1.candidate_id}/submit`, {
    techSolution: '0.4mm 高速背板平台改型，LCP 体系',
    deliveryPromise: '样品 7 天 / 批量 15 天', payMethod: '30% 预付',
    responses: [{ rfqParamId: 2, response: 'satisfy', value: '±0.03' }],
    tiers: [{ minQty: 100, price: 3.2 }, { minQty: 20000, price: 2.98 }, { minQty: 50000, price: 2.85 }],
  }, T.s1);
  const bidS2 = await api('POST', `/bid/${c2.candidate_id}/submit`, {
    techSolution: '冲压端子方案，成本优势', deliveryPromise: '批量 18 天',
    tiers: [{ minQty: 100, price: 2.95 }, { minQty: 50000, price: 2.62 }],
  }, T.s2);
  const bidId1 = bidS1.data.bidId;
  const peekByRival = await api('GET', `/bid/${bidId1}`, null, T.s2);
  const peekByBuyer = await api('GET', `/bid/${bidId1}`, null, T.buyer);
  const peekBySelf = await api('GET', `/bid/${bidId1}`, null, T.s1);
  check('规则7', '报价保密：其他供应商不可见（403）', peekByRival.status === 403, peekByRival.message);
  check('规则7', '报价保密：本单采购商可见价格', peekByBuyer.status === 200 && peekByBuyer.data.tiers.length === 3 && Number(peekByBuyer.data.tiers[2].price) === 2.85);
  check('规则7', '报价保密：供应商本人可见自己的报价', peekBySelf.status === 200);
  const candAsBuyer = await api('GET', `/rfq/${d1.rfqId}/candidates`, null, T.buyer);
  check('规则7', '采购商候选列表含各家阶梯报价（仅采购商视角）', candAsBuyer.data.every((x) => !x.bid_id || Array.isArray(x.price_tiers)));

  // ---------- R7 报价版本历史（规则 8：入围前任意修改留痕） ----------
  await api('POST', `/bid/${c1.candidate_id}/submit`, {
    techSolution: '0.4mm 高速背板平台改型 V2：端子结构优化', changeNote: '降价+方案优化',
    tiers: [{ minQty: 100, price: 3.1 }, { minQty: 50000, price: 2.75 }],
  }, T.s1);
  const bidAfterV2 = await api('GET', `/bid/${bidId1}`, null, T.buyer);
  check('规则8', '修改报价生成 V2，历史版本全部留档', bidAfterV2.data.current_version === 2 && bidAfterV2.data.versions.length === 2, `版本数=${bidAfterV2.data.versions.length}`);

  // ---------- R8 入围锁定（规则 8） ----------
  await api('POST', `/rfq/${d1.rfqId}/shortlist`, { supplierId: c1.supplier_enterprise_id }, T.buyer);
  const editLocked = await api('POST', `/bid/${c1.candidate_id}/submit`, { tiers: [{ minQty: 1, price: 1.0 }] }, T.s1);
  check('规则8', '入围 shortlist 后报价锁定，修改被拒', editLocked.status === 409 && /锁定/.test(editLocked.message), editLocked.message);

  // ---------- R9 截止前 8 小时统一锁定（规则 8） ----------
  const rfq2 = await api('POST', '/rfq', {
    title: '车规连接器壳体（锁定测试单）', cat1Id: 1, batchQty: 30000,
    params: [{ name: '材料要求', value: 'PA66', unit: '', isHard: true }],
    batches: [{ batchNo: 1, quantity: 30000, requiredDate: '2027-01-10' }],
  }, T.buyer);
  const cands2 = await api('GET', `/rfq/${rfq2.data.rfqId}/candidates`, null, T.buyer);
  const c2s2 = cands2.data.find((x) => x.supplier.includes('联创'));
  // 时间穿越：把应标截止改到 2 小时后（进入截止前 8 小时锁定窗口）
  await pool.query('UPDATE match_candidate SET bid_deadline = DATE_ADD(NOW(), INTERVAL 2 HOUR) WHERE id = ?', [c2s2.candidate_id]);
  const lateBid = await api('POST', `/bid/${c2s2.candidate_id}/submit`, { tiers: [{ minQty: 1, price: 2.0 }] }, T.s2);
  check('规则8', '截止前 8 小时内提交被拒（统一锁定）', lateBid.status === 409 && /8 小时/.test(lateBid.message), lateBid.message);

  // ---------- R10 定标留痕（规则 9 / BUY-15/17） ----------
  const award = await api('POST', `/rfq/${d1.rfqId}/award`, { supplierId: c1.supplier_enterprise_id }, T.buyer);
  const awardDup = await api('POST', `/rfq/${d1.rfqId}/award`, { supplierId: c1.supplier_enterprise_id }, T.buyer);
  const awardRec = await api('GET', `/rfq/${d1.rfqId}/award`, null, T.buyer);
  check('规则9', '定标生成不可篡改记录（成交价取批量档 2.75 + SHA-256 哈希）',
    award.status === 200 && /^[a-f0-9]{64}$/.test(award.data.recordHash) && Number(award.data.finalPrice) === 2.75,
    `price=${award.data.finalPrice}`);
  check('规则9', '重复定标被拒（不可篡改）', awardDup.status === 409);
  check('BUY-17', '定标记录可追溯（含方案快照与决策人）', awardRec.status === 200 && !!awardRec.data.bid_snapshot_json);

  // ---------- R11 分批交付判定（规则 10 / SUP-16） ----------
  const [batches] = await pool.query('SELECT id, batch_no, required_date FROM rfq_delivery_batch WHERE rfq_id = ? ORDER BY batch_no', [d1.rfqId]);
  const [creditBefore] = await pool.query('SELECT batch_early, batch_ontime, batch_late FROM credit_score WHERE enterprise_id = ?', [c1.supplier_enterprise_id]);
  const cb = creditBefore[0] || { batch_early: 0, batch_ontime: 0, batch_late: 0 };
  const reg1 = await api('POST', `/delivery/${batches[0].id}/register`, { actualDate: '2026-12-18' }, T.s1); // 提前 2 天
  const reg2 = await api('POST', `/delivery/${batches[1].id}/register`, { actualDate: '2026-12-28' }, T.s1); // 准时
  const reg3 = await api('POST', `/delivery/${batches[2].id}/register`, { actualDate: '2027-01-08' }, T.s1); // 延迟 3 天
  check('规则10', '批次1 判定：提前 2 天', reg1.data.judge === 'early' && reg1.data.diffDays === 2, reg1.message);
  check('规则10', '批次2 判定：准时', reg2.data.judge === 'ontime');
  check('规则10', '批次3 判定：延迟 3 天', reg3.data.judge === 'late' && reg3.data.diffDays === -3);
  const regByWrong = await api('POST', `/delivery/${batches[0].id}/register`, { actualDate: '2026-12-18' }, T.s2);
  check('规则10', '非中标供应商不能登记交付', regByWrong.status === 403 || regByWrong.status === 409);

  // ---------- R12 交付确认计入准时率（BUY-18 / TRU-02） ----------
  for (const bt of batches) await api('POST', `/delivery/${bt.id}/confirm`, null, T.buyer);
  const [credit] = await pool.query('SELECT batch_early, batch_ontime, batch_late, ontime_rate FROM credit_score WHERE enterprise_id = ?', [c1.supplier_enterprise_id]);
  const c0 = credit[0];
  const totalB = c0.batch_early + c0.batch_ontime + c0.batch_late;
  const expectRate = Math.round(((c0.batch_early + c0.batch_ontime) / totalB) * 10000) / 100;
  check('BUY-18', '采购商确认后履约档案各 +1，准时率按批次重算',
    c0.batch_early === cb.batch_early + 1 && c0.batch_ontime === cb.batch_ontime + 1 && c0.batch_late === cb.batch_late + 1 && Number(c0.ontime_rate) === expectRate,
    `准时率=${c0.ontime_rate}%（提前${c0.batch_early}/准时${c0.batch_ontime}/延迟${c0.batch_late}）`);

  // ---------- R13 放弃原因反馈（SUP-12 / ENG-05） ----------
  const cands2b = await api('GET', `/rfq/${rfq2.data.rfqId}/candidates`, null, T.buyer);
  const c2s1 = cands2b.data.find((x) => x.supplier.includes('精连'));
  const decline = await api('POST', `/bid/${c2s1.candidate_id}/decline`, { reason: '产能不足' }, T.s1);
  const [dc] = await pool.query("SELECT status, decline_reason FROM match_candidate WHERE id = ?", [c2s1.candidate_id]);
  check('SUP-12', '放弃应标须记录原因（反哺匹配模型）', decline.status === 200 && dc[0].status === 'declined' && dc[0].decline_reason === '产能不足');

  // ---------- 汇总 ----------
  const pass = results.filter((r) => r.pass).length;
  console.log('\n========================================');
  console.log(`验收结果：${pass} / ${results.length} 通过`);
  console.log('========================================');
  await pool.end();
  process.exit(pass === results.length ? 0 : 1);
}

main().catch((e) => { console.error('验收执行异常：', e); process.exit(1); });
