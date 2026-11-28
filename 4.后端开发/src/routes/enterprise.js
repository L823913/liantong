// 企业中心路由：企业信息聚合查询 / 基本信息修改
const express = require('express');
const pool = require('../db');
const { authRequired, adminRequired } = require('../middleware/auth');

const router = express.Router();

// ============================================================================
// GET /api/enterprise/profile  企业中心聚合数据
// 返回：企业完整信息 + 成员列表 + 当前用户最近登录记录
// ============================================================================
router.get('/profile', authRequired, async (req, res) => {
  const entId = req.user.enterpriseId;
  const [ents] = await pool.query('SELECT * FROM enterprise WHERE id = ?', [entId]);
  if (ents.length === 0) return res.status(404).json({ code: 404, message: '企业不存在' });
  const e = ents[0];

  const [members] = await pool.query(
    `SELECT id, account, real_name, department, position, role, is_enterprise_admin, approval_status, created_at
       FROM user_account WHERE enterprise_id = ? ORDER BY id ASC`,
    [entId]
  );
  const [logs] = await pool.query(
    `SELECT ip, device, result, fail_reason, created_at
       FROM login_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
    [req.user.userId]
  );

  return res.json({
    code: 0,
    data: {
      enterprise: {
        id: e.id,
        name: e.name,
        creditCode: e.credit_code,
        businessScope: e.business_scope,
        province: e.province,
        city: e.city,
        district: e.district,
        address: e.address,
        scale: e.scale,
        foundedYear: e.founded_year,
        website: e.website,
        trustLevel: e.trust_level,
        certStatus: e.cert_status,
        annualReviewDue: e.annual_review_due,
        isBuyer: !!e.is_buyer,
        isSupplier: !!e.is_supplier,
        createdAt: e.created_at,
      },
      members,
      loginLogs: logs,
    },
  });
});

// ============================================================================
// PUT /api/enterprise  修改企业基本信息（仅企业管理员）
// 工商编号变更会自动重置认证状态为待核验
// ============================================================================
router.put('/', authRequired, adminRequired, async (req, res) => {
  const { businessScope, province, city, district, scale, foundedYear, website, creditCode } = req.body || {};
  const entId = req.user.enterpriseId;

  const [ents] = await pool.query('SELECT credit_code FROM enterprise WHERE id = ?', [entId]);
  if (ents.length === 0) return res.status(404).json({ code: 404, message: '企业不存在' });

  let certReset = false;
  let sql = 'UPDATE enterprise SET business_scope=?, province=?, city=?, district=?, scale=?, founded_year=?, website=?';
  const params = [
    businessScope || null, province || null, city || null, district || null,
    scale || null, foundedYear || null, website || null,
  ];
  if (creditCode && creditCode.trim() && creditCode.trim() !== ents[0].credit_code) {
    sql += ', credit_code=?, cert_status=?';
    params.push(creditCode.trim(), 'pending');
    certReset = true;
  }
  sql += ' WHERE id=?';
  params.push(entId);

  try {
    await pool.query(sql, params);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ code: 409, message: '该统一信用代码已被其他企业使用' });
    }
    throw e;
  }
  return res.json({
    code: 0,
    message: certReset ? '已保存；工商编号变更，已重新提交核验（认证标识暂时隐藏）' : '企业基本信息已保存',
    data: { certReset },
  });
});

module.exports = router;
