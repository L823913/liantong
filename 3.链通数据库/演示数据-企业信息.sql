-- 演示数据：完善测试企业（苏州汇川精密电子有限公司）的档案信息
-- 执行方式：mysql -u root -p --default-character-set=utf8mb4 < 演示数据-企业信息.sql
USE `链通1.0`;
UPDATE enterprise SET
  name = '苏州汇川精密电子有限公司',
  business_scope = '精密连接器、汽车线束组件的研发制造；精密模具设计与加工；电子元器件销售。',
  province = '江苏省', city = '苏州市', district = '工业园区',
  address = '苏州工业园区金鸡湖大道 1355 号',
  scale = '100–500 人',
  founded_year = 2011,
  website = 'https://www.hc-precision.cn',
  credit_code = '91320594MA1WCD2X8K',
  cert_status = 'verified',
  trust_level = 'L2',
  cert_time = NOW(),
  annual_review_due = '2027-06-30',
  is_buyer = 1,
  is_supplier = 1
WHERE id = 1;
SELECT id, name, credit_code, trust_level, cert_status FROM enterprise WHERE id = 1;
