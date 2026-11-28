// 链通后端服务入口
const express = require('express');
const cors = require('cors');
require('dotenv').config();

const pool = require('./db');
const authRoutes = require('./routes/auth');
const enterpriseRoutes = require('./routes/enterprise');
const rfqRoutes = require('./routes/rfq');
const bidRoutes = require('./routes/bid');
const deliveryRoutes = require('./routes/delivery');

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// 健康检查
app.get('/api/health', async (req, res) => {
  try {
    const [r] = await pool.query('SELECT COUNT(*) AS tables_cnt FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?', [process.env.DB_NAME || '链通1.0']);
    res.json({ code: 0, message: '链通服务运行中', db: process.env.DB_NAME, tables: r[0].tables_cnt });
  } catch (e) {
    res.status(500).json({ code: 500, message: '数据库连接失败：' + e.message });
  }
});

// 业务路由
app.use('/api/auth', authRoutes);
app.use('/api/enterprise', enterpriseRoutes);
app.use('/api/rfq', rfqRoutes);
app.use('/api/bid', bidRoutes);
app.use('/api/delivery', deliveryRoutes);

// 404
app.use((req, res) => res.status(404).json({ code: 404, message: '接口不存在' }));

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  console.log(`✅ 链通后端已启动：http://localhost:${PORT}`);
  console.log(`   数据库：${process.env.DB_NAME} @ ${process.env.DB_HOST}:${process.env.DB_PORT}`);
});
