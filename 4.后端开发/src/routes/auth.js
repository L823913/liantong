// 认证路由：注册（审批制）/ 登录 / 当前用户 / 成员审批
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { authRequired, adminRequired, signToken } = require('../middleware/auth');

const router = express.Router();

/** 写登录日志（成功 / 失败 / 拦截都留痕 —— 对应企业中心"最近登录记录"） */
async function writeLoginLog(userId, req, result, failReason = null) {
  try {
    await pool.query(
      'INSERT INTO login_log (user_id, ip, ip_region, device, result, fail_reason) VALUES (?,?,?,?,?,?)',
      [userId, req.ip || '', '', (req.headers['user-agent'] || '').slice(0, 120), result, failReason]
    );
  } catch (e) {
    console.error('写登录日志失败：', e.message);
  }
}

// ============================================================================
// POST /api/auth/register  注册申请（企业管理员审批制）
// body: { enterpriseName, creditCode?, realName, department, position, account, password }
// 规则：企业首位注册人自动成为企业管理员（直接可用）；后续成员须经管理员审批后方可登录
// ============================================================================
router.post('/register', async (req, res) => {
  const { enterpriseName, creditCode, realName, department, position, account, password } = req.body || {};

  // 1. 参数校验
  const required = { enterpriseName: '企业名称', realName: '员工姓名', department: '所属部门', position: '人员岗位', account: '账户（手机号）', password: '密码' };
  for (const [key, label] of Object.entries(required)) {
    if (!req.body[key] || !String(req.body[key]).trim()) {
      return res.status(400).json({ code: 400, message: `请填写${label}` });
    }
  }
  if (!/^1[3-9]\d{9}$/.test(account)) {
    return res.status(400).json({ code: 400, message: '账户须为有效的 11 位手机号' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ code: 400, message: '密码至少 8 位' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // 2. 账户唯一性
    const [dup] = await conn.query('SELECT id FROM user_account WHERE account = ?', [account]);
    if (dup.length > 0) {
      await conn.rollback();
      return res.status(409).json({ code: 409, message: '该账户已注册，请直接登录或找回密码' });
    }

    // 3. 企业：存在则挂靠，不存在则创建（工商核验走后续企业认证流程）
    let enterpriseId;
    const [ents] = await conn.query('SELECT id FROM enterprise WHERE name = ?', [enterpriseName.trim()]);
    if (ents.length > 0) {
      enterpriseId = ents[0].id;
    } else {
      // 统一信用代码未填时生成临时编码（18 位内），待企业认证时补录核验
      const tempCode = (creditCode && creditCode.trim()) || ('TEMP' + String(Date.now())).slice(0, 18);
      const [r] = await conn.query(
        'INSERT INTO enterprise (name, credit_code, cert_status) VALUES (?,?,?)',
        [enterpriseName.trim(), tempCode, 'pending']
      );
      enterpriseId = r.insertId;
    }

    // 4. 是否企业首位成员 → 自动成为企业管理员（直接可用）
    const [cnt] = await conn.query('SELECT COUNT(*) AS c FROM user_account WHERE enterprise_id = ?', [enterpriseId]);
    const isFirst = cnt[0].c === 0;

    // 5. 创建用户（密码 bcrypt 加密）
    const hash = bcrypt.hashSync(String(password), 10);
    const [ur] = await conn.query(
      `INSERT INTO user_account
        (enterprise_id, account, password_hash, real_name, department, position, role,
         is_enterprise_admin, approval_status, approved_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        enterpriseId, account, hash, realName.trim(), department.trim(), position.trim(),
        isFirst ? 'admin' : 'readonly',
        isFirst ? 1 : 0,
        isFirst ? 'approved' : 'pending',
        isFirst ? new Date() : null,
      ]
    );

    await conn.commit();
    return res.json({
      code: 0,
      message: isFirst
        ? '注册成功：你是该企业首位成员，已成为企业管理员，可直接登录'
        : '注册申请已提交，等待企业管理员审批，审批通过后方可登录',
      data: { userId: ur.insertId, enterpriseId, needApproval: !isFirst, isEnterpriseAdmin: isFirst },
    });
  } catch (e) {
    await conn.rollback();
    console.error('注册失败：', e);
    return res.status(500).json({ code: 500, message: '注册失败，请稍后重试' });
  } finally {
    conn.release();
  }
});

// ============================================================================
// POST /api/auth/login  登录
// body: { enterpriseName, account, password }
// 拦截规则：待审批 / 已驳回 / 已停用 / 企业名称不匹配 / 密码错误
// ============================================================================
router.post('/login', async (req, res) => {
  const { enterpriseName, account, password } = req.body || {};
  if (!enterpriseName || !account || !password) {
    return res.status(400).json({ code: 400, message: '请填写企业名称、账户与密码' });
  }

  const [rows] = await pool.query(
    `SELECT u.*, e.name AS ent_name, e.trust_level, e.is_buyer, e.is_supplier, e.cert_status
       FROM user_account u
       JOIN enterprise e ON e.id = u.enterprise_id
      WHERE u.account = ?`,
    [account]
  );
  if (rows.length === 0) {
    return res.status(401).json({ code: 401, message: '账户不存在，请先注册' });
  }
  const u = rows[0];

  if (u.ent_name !== enterpriseName.trim()) {
    await writeLoginLog(u.id, req, 'failed', '企业名称与账户不匹配');
    return res.status(401).json({ code: 401, message: '企业名称与该账户不匹配' });
  }
  if (u.approval_status === 'pending') {
    await writeLoginLog(u.id, req, 'blocked', '账户待企业管理员审批');
    return res.status(403).json({ code: 403, message: '该账户尚待企业管理员审批，审批通过后方可登录' });
  }
  if (u.approval_status === 'rejected') {
    await writeLoginLog(u.id, req, 'blocked', '注册申请已被驳回');
    return res.status(403).json({ code: 403, message: '该账户的注册申请已被驳回，请联系企业管理员' });
  }
  if (u.status !== 'normal') {
    await writeLoginLog(u.id, req, 'blocked', '账户已停用');
    return res.status(403).json({ code: 403, message: '账户已停用，请联系企业管理员' });
  }
  if (!bcrypt.compareSync(String(password), u.password_hash)) {
    await writeLoginLog(u.id, req, 'failed', '密码错误');
    return res.status(401).json({ code: 401, message: '密码错误' });
  }

  await writeLoginLog(u.id, req, 'success');
  const token = signToken(u);
  return res.json({
    code: 0,
    message: '登录成功',
    data: {
      token,
      user: {
        id: u.id,
        realName: u.real_name,
        department: u.department,
        position: u.position,
        role: u.role,
        isEnterpriseAdmin: !!u.is_enterprise_admin,
      },
      enterprise: {
        id: u.enterprise_id,
        name: u.ent_name,
        trustLevel: u.trust_level,
        isBuyer: !!u.is_buyer,
        isSupplier: !!u.is_supplier,
        certStatus: u.cert_status,
      },
    },
  });
});

// ============================================================================
// GET /api/auth/me  当前登录用户信息（前端刷新后恢复会话）
// ============================================================================
router.get('/me', authRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT u.id, u.real_name, u.department, u.position, u.role, u.is_enterprise_admin,
            e.id AS ent_id, e.name AS ent_name, e.trust_level, e.is_buyer, e.is_supplier, e.cert_status
       FROM user_account u JOIN enterprise e ON e.id = u.enterprise_id
      WHERE u.id = ?`,
    [req.user.userId]
  );
  if (rows.length === 0) return res.status(404).json({ code: 404, message: '用户不存在' });
  const u = rows[0];
  return res.json({
    code: 0,
    data: {
      user: { id: u.id, realName: u.real_name, department: u.department, position: u.position, role: u.role, isEnterpriseAdmin: !!u.is_enterprise_admin },
      enterprise: { id: u.ent_id, name: u.ent_name, trustLevel: u.trust_level, isBuyer: !!u.is_buyer, isSupplier: !!u.is_supplier, certStatus: u.cert_status },
    },
  });
});

// ============================================================================
// GET /api/auth/pending  待审批成员列表（仅企业管理员）
// ============================================================================
router.get('/pending', authRequired, adminRequired, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, account, real_name, department, position, created_at
       FROM user_account
      WHERE enterprise_id = ? AND approval_status = 'pending'
      ORDER BY created_at ASC`,
    [req.user.enterpriseId]
  );
  return res.json({ code: 0, data: rows });
});

// ============================================================================
// POST /api/auth/approve  审批成员（仅企业管理员）
// body: { userId, action: 'approve' | 'reject', reason? }
// ============================================================================
router.post('/approve', authRequired, adminRequired, async (req, res) => {
  const { userId, action, reason } = req.body || {};
  if (!userId || !['approve', 'reject'].includes(action)) {
    return res.status(400).json({ code: 400, message: '参数错误' });
  }
  const [rows] = await pool.query(
    "SELECT id FROM user_account WHERE id = ? AND enterprise_id = ? AND approval_status = 'pending'",
    [userId, req.user.enterpriseId]
  );
  if (rows.length === 0) {
    return res.status(404).json({ code: 404, message: '待审批成员不存在或已处理' });
  }
  await pool.query(
    'UPDATE user_account SET approval_status = ?, approver_id = ?, approved_at = ?, reject_reason = ? WHERE id = ?',
    [action === 'approve' ? 'approved' : 'rejected', req.user.userId, action === 'approve' ? new Date() : null, action === 'reject' ? (reason || '未通过审批') : null, userId]
  );
  return res.json({ code: 0, message: action === 'approve' ? '已通过该成员的注册申请' : '已驳回该申请' });
});

module.exports = router;
