// JWT 鉴权中间件
const jwt = require('jsonwebtoken');
require('dotenv').config();

const SECRET = process.env.JWT_SECRET || 'liantong-dev-secret-2026';

/** 鉴权：校验 Authorization: Bearer <token>，通过后挂载 req.user */
function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ code: 401, message: '未登录或登录已过期' });
  }
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ code: 401, message: '登录状态无效，请重新登录' });
  }
}

/** 仅企业管理员可用 */
function adminRequired(req, res, next) {
  if (!req.user || !req.user.isEnterpriseAdmin) {
    return res.status(403).json({ code: 403, message: '仅企业管理员可执行此操作' });
  }
  next();
}

function signToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      enterpriseId: user.enterprise_id,
      role: user.role,
      isEnterpriseAdmin: !!user.is_enterprise_admin,
    },
    SECRET,
    { expiresIn: process.env.JWT_EXPIRES || '7d' }
  );
}

module.exports = { authRequired, adminRequired, signToken };
