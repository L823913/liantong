// Mock 数据种子：3 家供应商企业（含账号/能力画像/材料工艺/认证/信誉分）
// 设计意图：S1/S2 满足 ±0.05 精度硬匹配；S3 精度 ±0.08 → 用于验证"一票否决"
// 幂等：按 credit_code 判重，可重复执行
const bcrypt = require('bcryptjs');
const pool = require('./db');

const SUPPLIERS = [
  {
    code: 'SEED0000000000S1', name: '苏州精连电子有限公司', account: '13700000001', contact: '张工',
    trust: 'L3', precision: '±0.03', capacity: '1,200,000', util: 72, moq: '500 件', lead: '样品 7 天 / 批量 15 天',
    materials: ['PA66', 'PBT', 'LCP', '磷青铜'], crafts: ['精密注塑', '高速冲压', '电镀（镀金/镀锡）'],
    certs: ['ISO9001', 'IATF16949', 'UL'], credit: 4.8, deals: 41,
  },
  {
    code: 'SEED0000000000S2', name: '东莞联创精密五金', account: '13700000002', contact: '刘经理',
    trust: 'L3', precision: '±0.05', capacity: '2,000,000', util: 81, moq: '1000 件', lead: '样品 7 天 / 批量 18 天',
    materials: ['PA66', '黄铜', '磷青铜'], crafts: ['精密注塑', '高速冲压'],
    certs: ['ISO9001', 'UL'], credit: 4.6, deals: 57,
  },
  {
    code: 'SEED0000000000S3', name: '宁波海川机械有限公司', account: '13700000003', contact: '陈工',
    trust: 'L2', precision: '±0.08', capacity: '1,500,000', util: 64, moq: '500 件', lead: '样品 10 天 / 批量 22 天',
    materials: ['PA66', 'PBT'], crafts: ['精密注塑'],
    certs: ['ISO9001'], credit: 4.4, deals: 19,
  },
];

async function seed() {
  const hash = bcrypt.hashSync('Sup@2026pass', 10);
  for (const s of SUPPLIERS) {
    const [exist] = await pool.query('SELECT id FROM enterprise WHERE credit_code = ?', [s.code]);
    if (exist.length) { console.log(`跳过（已存在）：${s.name}`); continue; }

    const [e] = await pool.query(
      `INSERT INTO enterprise (name, credit_code, business_scope, province, city, is_buyer, is_supplier, trust_level, cert_status, cert_time)
       VALUES (?,?,?,?,?,0,1,?,'verified',NOW())`,
      [s.name, s.code, '精密连接器与组件的研发制造', '江苏省', '苏州市', s.trust]
    );
    const entId = e.insertId;

    await pool.query(
      `INSERT INTO user_account (enterprise_id, account, password_hash, real_name, department, position, role, is_enterprise_admin, approval_status, approved_at)
       VALUES (?,?,?,?,?,?,'admin',1,'approved',NOW())`,
      [entId, s.account, hash, s.contact, '销售部', '销售经理']
    );

    const [p] = await pool.query(
      `INSERT INTO supplier_profile (enterprise_id, precision_range, min_pitch, moq, monthly_capacity, capacity_utilization, typical_lead_time, completeness, status, next_review_at)
       VALUES (?,?,?,?,?,?,?,92,'active', DATE_ADD(CURDATE(), INTERVAL 12 MONTH))`,
      [entId, s.precision, '0.35 mm', s.moq, s.capacity, s.util, s.lead]
    );
    const profileId = p.insertId;

    await pool.query('INSERT INTO profile_category (profile_id, category_id, is_primary) VALUES (?,1,1)', [profileId]);
    for (const m of s.materials) await pool.query('INSERT INTO profile_material (profile_id, material_name) VALUES (?,?)', [profileId, m]);
    for (const c of s.crafts) await pool.query('INSERT INTO profile_craft (profile_id, craft_name) VALUES (?,?)', [profileId, c]);
    for (const c of s.certs) {
      await pool.query(
        `INSERT INTO certification (enterprise_id, cert_category, cert_name, cert_no, verify_method, verify_status, verified_at, valid_until, status)
         VALUES (?,'system',?,?, 'official_api','verified',NOW(), DATE_ADD(CURDATE(), INTERVAL 18 MONTH),'valid')`,
        [entId, c, 'CN-' + s.code.slice(-2) + '-' + c]
      );
    }
    await pool.query(
      'INSERT INTO credit_score (enterprise_id, total_score, deal_count) VALUES (?,?,?)',
      [entId, s.credit, s.deals]
    );
    console.log(`已创建：${s.name}（企业ID ${entId}，账号 ${s.account} / Sup@2026pass）`);
  }
  console.log('Mock 数据灌入完成');
  await pool.end();
}

seed().catch((e) => { console.error(e); process.exit(1); });
