-- ============================================================================
-- 链通（LinkPass）数据库建表脚本
-- 数据库名称：链通1.0
-- 版本：V1.0    数据库：MySQL 8.0+    字符集：utf8mb4
-- 设计依据：《链通-产品需求文档PRD-V1.0.md》 + 前端原型（链通-前端原型.html）
--
-- 模块划分：
--   A. 账号与企业中心      （enterprise / user_account / login_log）
--   B. 类目与能力画像      （category / supplier_profile / profile_* / equipment / supplier_case）
--   C. 认证与信任体系      （certification / credit_score / credit_log / review / blacklist）
--   D. 需求单（RFQ）       （rfq / rfq_param / rfq_attachment / rfq_delivery_batch）
--   E. 匹配引擎            （match_candidate / match_rule_config）
--   F. 应标与澄清          （bid / bid_version / bid_param_response / bid_price_tier / clarification）
--   G. 定标与交付履约      （award_record / delivery_dispute）
--   H. 站内沟通            （conversation / message）
--   I. 新产品与运营端      （new_product / audit_task / notification / operation_log）
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `链通1.0`
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_general_ci;

USE `链通1.0`;

SET FOREIGN_KEY_CHECKS = 0;

-- ============================================================================
-- A. 账号与企业中心
-- ============================================================================

-- A1. 企业表（双边主体：同一企业可同时开通采购/供应身份，对应 PRD 4.2 / ACC-02 / ACC-03）
DROP TABLE IF EXISTS `enterprise`;
CREATE TABLE `enterprise` (
  `id`                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '企业ID',
  `name`              VARCHAR(128) NOT NULL COMMENT '企业名称（与营业执照一致，认证后锁定）',
  `credit_code`       VARCHAR(18)  NOT NULL COMMENT '统一社会信用代码 / 工商编号',
  `legal_person`      VARCHAR(64)  DEFAULT NULL COMMENT '法定代表人',
  `business_scope`    TEXT         DEFAULT NULL COMMENT '主营业务范围（企业中心可修改）',
  `province`          VARCHAR(32)  DEFAULT NULL COMMENT '省',
  `city`              VARCHAR(32)  DEFAULT NULL COMMENT '市',
  `district`          VARCHAR(32)  DEFAULT NULL COMMENT '区/县',
  `address`           VARCHAR(255) DEFAULT NULL COMMENT '注册/办公详细地址',
  `scale`             VARCHAR(32)  DEFAULT NULL COMMENT '企业规模：50人以下/50-100/100-500/500以上',
  `founded_year`      SMALLINT     DEFAULT NULL COMMENT '成立年份',
  `website`           VARCHAR(255) DEFAULT NULL COMMENT '企业官网',
  `business_license_url` VARCHAR(255) DEFAULT NULL COMMENT '营业执照扫描件（加密存储）',
  -- 双边身份（ACC-03）
  `is_buyer`          TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否开通采购身份：0否 1是',
  `is_supplier`       TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '是否开通供应身份：0否 1是',
  -- 三级信任标识（TRU-01）
  `trust_level`       CHAR(2)      NOT NULL DEFAULT 'L1' COMMENT '信任等级：L1实名认证 L2资质核验 L3平台交易认证',
  `cert_status`       VARCHAR(20)  NOT NULL DEFAULT 'pending' COMMENT '企业认证状态：pending待核验 verified已核验 rejected未通过',
  `cert_time`         DATETIME     DEFAULT NULL COMMENT '企业认证通过时间',
  `annual_review_due` DATE         DEFAULT NULL COMMENT '下次年审日期（画像年审 SUP-05）',
  `status`            VARCHAR(20)  NOT NULL DEFAULT 'normal' COMMENT '状态：normal正常 frozen冻结 blacklisted黑名单',
  `created_at`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at`        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_credit_code` (`credit_code`),
  KEY `idx_name` (`name`),
  KEY `idx_trust_level` (`trust_level`),
  KEY `idx_region` (`province`,`city`)
) ENGINE=InnoDB COMMENT='企业表（供需双边主体）';

-- A2. 用户账号表（注册申请制：必须经企业管理员审批后方可登录 —— 前端登录页规则）
DROP TABLE IF EXISTS `user_account`;
CREATE TABLE `user_account` (
  `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '用户ID',
  `enterprise_id`  BIGINT UNSIGNED NOT NULL COMMENT '所属企业ID',
  `account`        VARCHAR(32)  NOT NULL COMMENT '登录账户（手机号/企业账号）',
  `password_hash`  VARCHAR(128) NOT NULL COMMENT '密码哈希（bcrypt/argon2）',
  `salt`           VARCHAR(64)  DEFAULT NULL COMMENT '盐值',
  `real_name`      VARCHAR(64)  NOT NULL COMMENT '员工姓名（注册必填，审批核对用）',
  `department`     VARCHAR(64)  DEFAULT NULL COMMENT '所属部门（注册必填）',
  `position`       VARCHAR(64)  DEFAULT NULL COMMENT '人员岗位（注册必填）',
  `role`           VARCHAR(20)  NOT NULL DEFAULT 'readonly' COMMENT '平台角色：admin管理员 buyer采购员 seller销售员 tech技术员 readonly只读（ACC-04）',
  `is_enterprise_admin` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否企业管理员（首位注册人为管理员申请人）',
  -- 审批制准入：防外部人员自由注册
  `approval_status` VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT '审批状态：pending待企业管理员审批 approved已通过 rejected已驳回',
  `approver_id`    BIGINT UNSIGNED DEFAULT NULL COMMENT '审批人（企业管理员）用户ID',
  `approved_at`    DATETIME     DEFAULT NULL COMMENT '审批通过时间',
  `reject_reason`  VARCHAR(255) DEFAULT NULL COMMENT '驳回原因',
  `phone_verified` TINYINT(1)   NOT NULL DEFAULT 0 COMMENT '手机号是否已验证',
  `realname_verified` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '个人实名是否完成（ACC-05，关键操作前置）',
  `last_login_at`  DATETIME     DEFAULT NULL COMMENT '最近登录时间',
  `status`         VARCHAR(20)  NOT NULL DEFAULT 'normal' COMMENT '状态：normal正常 disabled停用',
  `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_account` (`account`),
  KEY `idx_enterprise` (`enterprise_id`),
  KEY `idx_approval` (`enterprise_id`,`approval_status`),
  CONSTRAINT `fk_user_ent` FOREIGN KEY (`enterprise_id`) REFERENCES `enterprise`(`id`)
) ENGINE=InnoDB COMMENT='用户账号表（企业管理员审批制）';

-- A3. 登录日志（企业中心-账号与安全-最近登录记录）
DROP TABLE IF EXISTS `login_log`;
CREATE TABLE `login_log` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`     BIGINT UNSIGNED NOT NULL COMMENT '用户ID',
  `ip`          VARCHAR(45)  DEFAULT NULL COMMENT '登录IP',
  `ip_region`   VARCHAR(64)  DEFAULT NULL COMMENT 'IP归属地',
  `device`      VARCHAR(128) DEFAULT NULL COMMENT '设备/浏览器标识',
  `result`      VARCHAR(20)  NOT NULL COMMENT '结果：success成功 blocked拦截 failed失败',
  `fail_reason` VARCHAR(128) DEFAULT NULL COMMENT '失败/拦截原因（如异地登录、待审批）',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_user_time` (`user_id`,`created_at`),
  CONSTRAINT `fk_login_user` FOREIGN KEY (`user_id`) REFERENCES `user_account`(`id`)
) ENGINE=InnoDB COMMENT='登录日志（异地拦截、审批拦截记录）';

-- ============================================================================
-- B. 类目与能力画像
-- ============================================================================

-- B1. 类目树（支持三级 + 手动输入"其他"，对应前端需求单向导级联）
DROP TABLE IF EXISTS `category`;
CREATE TABLE `category` (
  `id`        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `parent_id` BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '父类目ID，0为一级',
  `level`     TINYINT NOT NULL COMMENT '层级：1/2/3',
  `name`      VARCHAR(64) NOT NULL COMMENT '类目名称',
  `code`      VARCHAR(32) DEFAULT NULL COMMENT '类目编码',
  `demand_heat` INT DEFAULT 0 COMMENT '需求热度（月需求单数，首页展示）',
  `status`    VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT 'active启用 disabled停用',
  `sort`      INT NOT NULL DEFAULT 0 COMMENT '排序',
  PRIMARY KEY (`id`),
  KEY `idx_parent` (`parent_id`,`level`)
) ENGINE=InnoDB COMMENT='类目树（三级，长尾类目走自定义参数兜底）';

-- B2. 供应商能力画像主表（核心 ★，SUP-01/SUP-04：登记"能做什么"而非"有什么现货"）
DROP TABLE IF EXISTS `supplier_profile`;
CREATE TABLE `supplier_profile` (
  `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enterprise_id`  BIGINT UNSIGNED NOT NULL COMMENT '供应商企业ID',
  -- 量化能力字段（SUP-01 ④~⑧，硬匹配依据）
  `precision_range`     VARCHAR(64)  DEFAULT NULL COMMENT '精度范围（公差），如 ±0.03mm',
  `min_pitch`           VARCHAR(32)  DEFAULT NULL COMMENT '最小针距/最小特征尺寸',
  `spec_coverage`       VARCHAR(255) DEFAULT NULL COMMENT '规格覆盖范围',
  `moq`                 VARCHAR(32)  DEFAULT NULL COMMENT '最小起订量',
  `monthly_capacity`    VARCHAR(32)  DEFAULT NULL COMMENT '月产能',
  `capacity_utilization` DECIMAL(5,2) DEFAULT NULL COMMENT '当前产能利用率(%)',
  `typical_lead_time`   VARCHAR(128) DEFAULT NULL COMMENT '典型交期，如 样品7天/批量15天',
  -- 画像治理
  `completeness`   TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '画像完整度0-100，≥80才可进入候选池推送（SUP-04）',
  `version`        INT NOT NULL DEFAULT 1 COMMENT '画像版本号（修改留痕 SUP-05）',
  `last_review_at` DATETIME DEFAULT NULL COMMENT '最近年审时间',
  `next_review_at` DATE     DEFAULT NULL COMMENT '下次年审日期（每12个月强制复核）',
  `status`         VARCHAR(20) NOT NULL DEFAULT 'draft' COMMENT 'draft草稿 active生效（进入匹配池） suspended暂停',
  `created_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_enterprise` (`enterprise_id`),
  KEY `idx_status_completeness` (`status`,`completeness`),
  CONSTRAINT `fk_profile_ent` FOREIGN KEY (`enterprise_id`) REFERENCES `enterprise`(`id`)
) ENGINE=InnoDB COMMENT='供应商能力画像主表（匹配引擎供给侧数据源）';

-- B3. 画像-主营类目关联（多选）
DROP TABLE IF EXISTS `profile_category`;
CREATE TABLE `profile_category` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `profile_id` BIGINT UNSIGNED NOT NULL,
  `category_id` BIGINT UNSIGNED NOT NULL COMMENT '类目ID',
  `is_primary` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否主营',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_profile_cat` (`profile_id`,`category_id`),
  KEY `idx_category` (`category_id`),
  CONSTRAINT `fk_pc_profile` FOREIGN KEY (`profile_id`) REFERENCES `supplier_profile`(`id`)
) ENGINE=InnoDB COMMENT='画像-主营类目关联（硬匹配第一过滤维度）';

-- B4. 画像-可加工材料（支持自定义）
DROP TABLE IF EXISTS `profile_material`;
CREATE TABLE `profile_material` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `profile_id` BIGINT UNSIGNED NOT NULL,
  `material_name` VARCHAR(64) NOT NULL COMMENT '材料名称，如 PA66 / 磷青铜',
  `is_custom`  TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否企业自定义材料（前端「＋自定义」）',
  PRIMARY KEY (`id`),
  KEY `idx_profile` (`profile_id`),
  KEY `idx_material` (`material_name`),
  CONSTRAINT `fk_pm_profile` FOREIGN KEY (`profile_id`) REFERENCES `supplier_profile`(`id`)
) ENGINE=InnoDB COMMENT='画像-可加工材料';

-- B5. 画像-工艺能力
DROP TABLE IF EXISTS `profile_craft`;
CREATE TABLE `profile_craft` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `profile_id` BIGINT UNSIGNED NOT NULL,
  `craft_name` VARCHAR(64) NOT NULL COMMENT '工艺名称，如 精密注塑 / 高速冲压 / 电镀',
  `craft_param` VARCHAR(255) DEFAULT NULL COMMENT '工艺能力说明，如 800spm / 镀金0.05-1.0μm',
  PRIMARY KEY (`id`),
  KEY `idx_profile` (`profile_id`),
  KEY `idx_craft` (`craft_name`),
  CONSTRAINT `fk_pcr_profile` FOREIGN KEY (`profile_id`) REFERENCES `supplier_profile`(`id`)
) ENGINE=InnoDB COMMENT='画像-工艺能力';

-- B6. 设备清单（SUP-02：能力真实性佐证）
DROP TABLE IF EXISTS `equipment`;
CREATE TABLE `equipment` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `profile_id` BIGINT UNSIGNED NOT NULL,
  `equip_name` VARCHAR(64)  NOT NULL COMMENT '设备名称，如 精密注塑机',
  `brand_model` VARCHAR(128) DEFAULT NULL COMMENT '品牌/型号，如 FANUC α-S50iA',
  `quantity`   INT DEFAULT 1 COMMENT '数量',
  `work_range` VARCHAR(255) DEFAULT NULL COMMENT '加工范围，如 30-50T · ±0.02mm',
  `photo_url`  VARCHAR(255) DEFAULT NULL COMMENT '设备照片（真实性佐证）',
  `verified`   TINYINT(1) NOT NULL DEFAULT 0 COMMENT '平台是否已核验',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_profile` (`profile_id`),
  CONSTRAINT `fk_eq_profile` FOREIGN KEY (`profile_id`) REFERENCES `supplier_profile`(`id`)
) ENGINE=InnoDB COMMENT='设备清单（画像真实性佐证）';

-- B7. 历史案例库（SUP-03：可标记为应标引用）
DROP TABLE IF EXISTS `supplier_case`;
CREATE TABLE `supplier_case` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `profile_id` BIGINT UNSIGNED NOT NULL,
  `title`      VARCHAR(128) NOT NULL COMMENT '案例名称',
  `industry`   VARCHAR(64)  DEFAULT NULL COMMENT '应用行业，如 通信基站/新能源汽车',
  `params_json` JSON        DEFAULT NULL COMMENT '关键参数快照 {针距:0.4mm, 批量:200K/年...}',
  `batch_desc` VARCHAR(128) DEFAULT NULL COMMENT '批量描述',
  `images_json` JSON        DEFAULT NULL COMMENT '脱敏图纸/照片URL数组',
  `can_reference` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否可在应标中引用',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_profile` (`profile_id`),
  CONSTRAINT `fk_case_profile` FOREIGN KEY (`profile_id`) REFERENCES `supplier_profile`(`id`)
) ENGINE=InnoDB COMMENT='供应商历史案例库';

-- ============================================================================
-- C. 认证与信任体系
-- ============================================================================

-- C1. 认证资质（CRT-01~04：体系/产品/国家级，对接官方数据源核验，过期自动降权）
DROP TABLE IF EXISTS `certification`;
CREATE TABLE `certification` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enterprise_id` BIGINT UNSIGNED NOT NULL,
  `cert_category` VARCHAR(20) NOT NULL COMMENT '类别：system体系认证 product产品认证 national国家级背书',
  `cert_name`     VARCHAR(64) NOT NULL COMMENT '认证名称：ISO9001/IATF16949/UL/RoHS/高新技术企业…',
  `cert_no`       VARCHAR(64) DEFAULT NULL COMMENT '证书编号',
  `cert_file_url` VARCHAR(255) DEFAULT NULL COMMENT '证书扫描件',
  `verify_method` VARCHAR(32) DEFAULT NULL COMMENT '核验方式：official_api官方数据 manual人工核验',
  `verify_status` VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending待核验 verified已核验 rejected未通过',
  `verified_at`   DATETIME DEFAULT NULL COMMENT '核验通过时间',
  `valid_until`   DATE DEFAULT NULL COMMENT '有效期至（NULL=长期）',
  `status`        VARCHAR(20) NOT NULL DEFAULT 'valid' COMMENT 'valid有效 expiring临期(45天内) expired过期（过期自动降权 CRT-04）',
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ent_status` (`enterprise_id`,`verify_status`,`status`),
  KEY `idx_valid_until` (`valid_until`),
  CONSTRAINT `fk_cert_ent` FOREIGN KEY (`enterprise_id`) REFERENCES `enterprise`(`id`)
) ENGINE=InnoDB COMMENT='认证资质（官方核验 + 过期降权）';

-- C2. 信誉分（TRU-02：履约评价/交付准时率/响应速度/应标质量/纠纷记录）
DROP TABLE IF EXISTS `credit_score`;
CREATE TABLE `credit_score` (
  `id`             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enterprise_id`  BIGINT UNSIGNED NOT NULL,
  `total_score`    DECIMAL(3,1) NOT NULL DEFAULT 5.0 COMMENT '综合信誉分（0-5）',
  `ontime_rate`    DECIMAL(5,2) DEFAULT NULL COMMENT '交付准时率(%)，按批次统计（提前+准时的批次占比）',
  `batch_early`    INT NOT NULL DEFAULT 0 COMMENT '累计提前批次数',
  `batch_ontime`   INT NOT NULL DEFAULT 0 COMMENT '累计准时批次数',
  `batch_late`     INT NOT NULL DEFAULT 0 COMMENT '累计延迟批次数',
  `avg_response_hours` DECIMAL(6,1) DEFAULT NULL COMMENT '平均响应时长（小时）',
  `bid_quality_score`  DECIMAL(3,1) DEFAULT NULL COMMENT '应标质量分',
  `dispute_count`  INT NOT NULL DEFAULT 0 COMMENT '纠纷次数',
  `deal_count`     INT NOT NULL DEFAULT 0 COMMENT '平台成交单数（L3认证依据）',
  `updated_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_enterprise` (`enterprise_id`),
  CONSTRAINT `fk_credit_ent` FOREIGN KEY (`enterprise_id`) REFERENCES `enterprise`(`id`)
) ENGINE=InnoDB COMMENT='企业信誉分（影响匹配排序权重 ENG-02）';

-- C3. 信誉变动日志
DROP TABLE IF EXISTS `credit_log`;
CREATE TABLE `credit_log` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enterprise_id` BIGINT UNSIGNED NOT NULL,
  `change_type`   VARCHAR(32) NOT NULL COMMENT '变动类型：review评价 delivery交付 dispute纠纷 response响应',
  `delta`         DECIMAL(4,2) NOT NULL COMMENT '分值变化（正负）',
  `ref_id`        BIGINT UNSIGNED DEFAULT NULL COMMENT '关联单据ID（评价/批次/纠纷）',
  `remark`        VARCHAR(255) DEFAULT NULL,
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ent_time` (`enterprise_id`,`created_at`)
) ENGINE=InnoDB COMMENT='信誉分变动日志';

-- C4. 双向评价（TRU-03：需求单关闭后30天内互评）
DROP TABLE IF EXISTS `review`;
CREATE TABLE `review` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`        BIGINT UNSIGNED NOT NULL COMMENT '关联需求单（一需求一评价）',
  `from_enterprise_id` BIGINT UNSIGNED NOT NULL COMMENT '评价方',
  `to_enterprise_id`   BIGINT UNSIGNED NOT NULL COMMENT '被评价方',
  `direction`     VARCHAR(10) NOT NULL COMMENT '方向：buyer_to_supplier / supplier_to_buyer',
  `score`         TINYINT NOT NULL COMMENT '评分1-5',
  `tags_json`     JSON DEFAULT NULL COMMENT '标签数组，如 ["响应快","包装规范"]',
  `content`       VARCHAR(1000) DEFAULT NULL COMMENT '文字评价',
  `appeal_status` VARCHAR(20) NOT NULL DEFAULT 'none' COMMENT '申诉状态：none无 appealing申诉中 revoked已撤销（恶意评价申诉通道）',
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rfq_direction` (`rfq_id`,`direction`),
  KEY `idx_to_ent` (`to_enterprise_id`),
  CONSTRAINT `fk_review_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`)
) ENGINE=InnoDB COMMENT='双向评价（沉淀信誉体系）';

-- C5. 黑名单（TRU-05）
DROP TABLE IF EXISTS `blacklist`;
CREATE TABLE `blacklist` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enterprise_id` BIGINT UNSIGNED NOT NULL,
  `reason`        VARCHAR(500) NOT NULL COMMENT '列入原因',
  `created_by`    BIGINT UNSIGNED DEFAULT NULL COMMENT '操作运营ID',
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `released_at`   DATETIME DEFAULT NULL COMMENT '解除时间（NULL=生效中）',
  PRIMARY KEY (`id`),
  KEY `idx_ent` (`enterprise_id`)
) ENGINE=InnoDB COMMENT='平台黑名单';

-- ============================================================================
-- D. 需求单（RFQ）
-- ============================================================================

-- D1. 需求单主表（BUY-01~08：六步向导的全部业务字段）
DROP TABLE IF EXISTS `rfq`;
CREATE TABLE `rfq` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_no`        VARCHAR(32) NOT NULL COMMENT '需求单号，如 RFQ-2026-0092',
  `enterprise_id` BIGINT UNSIGNED NOT NULL COMMENT '采购企业ID',
  `creator_id`    BIGINT UNSIGNED NOT NULL COMMENT '创建人用户ID',
  `title`         VARCHAR(128) NOT NULL COMMENT '需求标题',
  -- 第1步：三级类目（支持"其他"手动输入）
  `cat1_id`       BIGINT UNSIGNED DEFAULT NULL COMMENT '一级类目ID',
  `cat2_id`       BIGINT UNSIGNED DEFAULT NULL COMMENT '二级类目ID',
  `cat3_id`       BIGINT UNSIGNED DEFAULT NULL COMMENT '三级类目ID',
  `cat_custom`    VARCHAR(255) DEFAULT NULL COMMENT '手动输入的自定义类目路径（选择"其他"时）',
  -- 第3步：技术备注（BUY-03：不参与硬匹配，仅研发对接）
  `tech_note`     TEXT DEFAULT NULL COMMENT '技术备注栏（富文本，结构化参数无法覆盖的深度信息）',
  -- 第5步：商务条款（BUY-05）
  `sample_qty`    INT DEFAULT NULL COMMENT '样品需求量',
  `batch_qty`     INT NOT NULL COMMENT '批量需求量',
  `target_price`  DECIMAL(12,4) DEFAULT NULL COMMENT '目标报价（可选填；NULL=面议）',
  `has_target_price` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否填写目标价（填写→高真实性标识+推送加权）',
  `pay_method`    VARCHAR(64) DEFAULT NULL COMMENT '付款方式偏好',
  `receive_address` VARCHAR(255) DEFAULT NULL COMMENT '收货地',
  `drawing_visibility` VARCHAR(32) NOT NULL DEFAULT 'shortlist' COMMENT '图纸可见权限：shortlist仅入围可见 all所有候选可见',
  -- 状态机（ENG-04 联动）
  `status`        VARCHAR(20) NOT NULL DEFAULT 'draft' COMMENT 'draft草稿 matching匹配中 bidding应标中 awarding评审中 awarded已定标 closed关闭 expired已过期 suspended长期挂起（流标兜底）',
  `close_reason`  VARCHAR(20) DEFAULT NULL COMMENT '关闭原因：success撮合成功 failed流标 cancelled取消',
  `valid_until`   DATETIME DEFAULT NULL COMMENT '有效期（默认14天，可延期一次）',
  `extended`      TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否已延期',
  `submitted_at`  DATETIME DEFAULT NULL COMMENT '提交时间',
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rfq_no` (`rfq_no`),
  KEY `idx_ent_status` (`enterprise_id`,`status`),
  KEY `idx_cat` (`cat1_id`,`cat2_id`,`cat3_id`),
  KEY `idx_valid` (`status`,`valid_until`),
  CONSTRAINT `fk_rfq_ent` FOREIGN KEY (`enterprise_id`) REFERENCES `enterprise`(`id`)
) ENGINE=InnoDB COMMENT='需求单主表（RFQ）';

-- D2. 需求参数（第2步：硬性/可协商，硬匹配 ENG-01 的一票否决依据）
DROP TABLE IF EXISTS `rfq_param`;
CREATE TABLE `rfq_param` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`      BIGINT UNSIGNED NOT NULL,
  `param_name`  VARCHAR(64) NOT NULL COMMENT '参数名，如 额定电流/插拔寿命',
  `param_value` VARCHAR(128) NOT NULL COMMENT '参数值，如 ≥3 / ≥5000',
  `unit`        VARCHAR(32) DEFAULT NULL COMMENT '单位',
  `is_hard`     TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1硬性要求（一票否决） 0可协商（仅参与评分）',
  `sort`        INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_rfq` (`rfq_id`),
  CONSTRAINT `fk_param_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='需求技术参数（硬匹配依据）';

-- D3. 图纸与附件（BUY-04：分级可见 + 水印）
DROP TABLE IF EXISTS `rfq_attachment`;
CREATE TABLE `rfq_attachment` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`     BIGINT UNSIGNED NOT NULL,
  `file_name`  VARCHAR(255) NOT NULL,
  `file_type`  VARCHAR(32) DEFAULT NULL COMMENT 'STEP/DWG/PDF/规格书等',
  `file_url`   VARCHAR(255) NOT NULL COMMENT '加密存储路径',
  `file_size`  BIGINT DEFAULT NULL COMMENT '字节数',
  `visibility` VARCHAR(20) NOT NULL DEFAULT 'shortlist' COMMENT 'shortlist仅入围 all全部候选',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rfq` (`rfq_id`),
  CONSTRAINT `fk_att_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='需求单图纸与附件';

-- D4. 交付批次（BUY-05/规则10：分批交付按批次记录与判定，SUP-16/BUY-18）
DROP TABLE IF EXISTS `rfq_delivery_batch`;
CREATE TABLE `rfq_delivery_batch` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`       BIGINT UNSIGNED NOT NULL,
  `batch_no`     INT NOT NULL COMMENT '批次序号',
  `quantity`     INT NOT NULL COMMENT '本批数量',
  `required_date` DATE NOT NULL COMMENT '要求交货日期（判定基准，必填）',
  -- 供应商交付登记（SUP-16）
  `actual_date`  DATE DEFAULT NULL COMMENT '实际交付日期（供应商登记）',
  `evidence_url` VARCHAR(255) DEFAULT NULL COMMENT '送货单/物流凭证',
  `registered_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '登记人（供应商）',
  `registered_at` DATETIME DEFAULT NULL COMMENT '登记时间',
  -- 系统判定 + 采购商确认（BUY-18）
  `judge_result` VARCHAR(20) DEFAULT NULL COMMENT '判定：early提前 ontime准时 late延迟（按批次独立判定）',
  `judge_diff_days` INT DEFAULT NULL COMMENT '偏差天数（正=提前 负=延迟）',
  `buyer_confirm_status` VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT '采购商确认：pending待确认 confirmed已确认 disputed有异议',
  `confirmed_by` BIGINT UNSIGNED DEFAULT NULL,
  `confirmed_at` DATETIME DEFAULT NULL,
  `status`       VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending待交付 delivered已交付 confirmed已确认生效',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rfq_batch` (`rfq_id`,`batch_no`),
  KEY `idx_judge` (`judge_result`),
  CONSTRAINT `fk_batch_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='交付批次（履约判定与准时率数据源）';

-- ============================================================================
-- E. 匹配引擎
-- ============================================================================

-- E1. 候选池/匹配推送（ENG-03/04 + SUP-10/12/15：推送、应标状态机）
DROP TABLE IF EXISTS `match_candidate`;
CREATE TABLE `match_candidate` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`        BIGINT UNSIGNED NOT NULL,
  `supplier_enterprise_id` BIGINT UNSIGNED NOT NULL,
  -- 匹配结果
  `hard_match_pass` TINYINT(1) NOT NULL COMMENT '硬匹配是否通过（一票否决结果）',
  `match_score`   DECIMAL(5,2) DEFAULT NULL COMMENT '匹配度评分0-100（ENG-02 五维加权）',
  `score_detail_json` JSON DEFAULT NULL COMMENT '评分明细 {参数契合:38,工艺材料:18,产能交期:13,认证经验:12,信誉响应:9}',
  `match_points`  VARCHAR(500) DEFAULT NULL COMMENT '匹配点说明（推送卡片展示："您的注塑工艺与±0.05mm精度符合要求"）',
  `is_partial`    TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否"部分匹配"档（流标兜底扩大推送，标注偏离项）',
  `rank_no`       INT DEFAULT NULL COMMENT '候选池排名（Top 8-15推送）',
  -- 推送与应标状态机（ENG-04）
  `status`        VARCHAR(20) NOT NULL DEFAULT 'pushed' COMMENT 'pushed已推送 read已读 clarifying澄清中 bidded已应标 declined已放弃 timeout超时',
  `pushed_at`     DATETIME DEFAULT NULL COMMENT '推送时间',
  `read_at`       DATETIME DEFAULT NULL COMMENT '已读时间',
  `bid_deadline`  DATETIME DEFAULT NULL COMMENT '应标截止（推送后72小时；前8小时锁定报价）',
  `shortlisted`   TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否被采购商确认为候选（shortlist，确认后报价锁定）',
  `shortlisted_at` DATETIME DEFAULT NULL,
  -- 放弃反馈（SUP-12：反哺匹配模型 ENG-05）
  `decline_reason` VARCHAR(32) DEFAULT NULL COMMENT '产能不足/精度达不到/价格不匹配/需求不清晰/交期无法满足/其他',
  `declined_at`   DATETIME DEFAULT NULL,
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rfq_supplier` (`rfq_id`,`supplier_enterprise_id`),
  KEY `idx_supplier_status` (`supplier_enterprise_id`,`status`),
  KEY `idx_rfq_score` (`rfq_id`,`match_score`),
  CONSTRAINT `fk_cand_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='候选池与匹配推送（应标状态机载体）';

-- E2. 匹配规则配置（ENG-01/02 + OPS-04：按类目可配置）
DROP TABLE IF EXISTS `match_rule_config`;
CREATE TABLE `match_rule_config` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `category_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '适用类目（NULL=全局默认）',
  `weight_param`    DECIMAL(4,2) NOT NULL DEFAULT 0.40 COMMENT '参数契合度权重',
  `weight_craft`    DECIMAL(4,2) NOT NULL DEFAULT 0.20 COMMENT '工艺/材料匹配权重',
  `weight_capacity` DECIMAL(4,2) NOT NULL DEFAULT 0.15 COMMENT '产能与交期权重',
  `weight_cert`     DECIMAL(4,2) NOT NULL DEFAULT 0.15 COMMENT '认证与行业经验权重',
  `weight_credit`   DECIMAL(4,2) NOT NULL DEFAULT 0.10 COMMENT '历史信誉与响应权重',
  `push_threshold`  DECIMAL(5,2) NOT NULL DEFAULT 60.00 COMMENT '推送分数阈值',
  `pool_min`        INT NOT NULL DEFAULT 8  COMMENT '候选池下限',
  `pool_max`        INT NOT NULL DEFAULT 15 COMMENT '候选池上限',
  `weekly_push_limit` INT NOT NULL DEFAULT 20 COMMENT '供应商每周推送上限（ENG-06防骚扰频控）',
  `status`      VARCHAR(20) NOT NULL DEFAULT 'active',
  `updated_by`  BIGINT UNSIGNED DEFAULT NULL COMMENT '配置运营ID',
  `updated_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_category` (`category_id`)
) ENGINE=InnoDB COMMENT='匹配引擎规则配置（权重/阈值/候选池规模）';

-- ============================================================================
-- F. 应标与澄清
-- ============================================================================

-- F1. 应标方案主表（SUP-14：报价保密/独立报价/版本/锁定规则 —— 规则7、8）
DROP TABLE IF EXISTS `bid`;
CREATE TABLE `bid` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `candidate_id` BIGINT UNSIGNED NOT NULL COMMENT '关联候选记录（rfq+supplier唯一）',
  `rfq_id`       BIGINT UNSIGNED NOT NULL,
  `supplier_enterprise_id` BIGINT UNSIGNED NOT NULL,
  `tech_solution` TEXT DEFAULT NULL COMMENT '技术方案说明',
  `delivery_promise` VARCHAR(128) DEFAULT NULL COMMENT '交期承诺',
  `pay_method`   VARCHAR(64) DEFAULT NULL COMMENT '付款方式',
  `capacity_commit` VARCHAR(255) DEFAULT NULL COMMENT '产能承诺',
  `case_ids_json` JSON DEFAULT NULL COMMENT '引用的历史案例ID数组',
  `current_version` INT NOT NULL DEFAULT 1 COMMENT '当前版本号（入围前可任意修改）',
  -- 锁定规则（规则8）：入围锁定 / 截止前8小时统一锁定
  `is_locked`    TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否锁定（锁定后不可修改）',
  `lock_reason`  VARCHAR(20) DEFAULT NULL COMMENT 'shortlist入围锁定 / deadline截止锁定',
  `locked_at`    DATETIME DEFAULT NULL,
  `status`       VARCHAR(20) NOT NULL DEFAULT 'submitted' COMMENT 'submitted已提交 viewed被查看 shortlisted入围 rejected未入围 awarded已中标',
  `submitted_at` DATETIME DEFAULT NULL,
  `created_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_candidate` (`candidate_id`),
  KEY `idx_rfq` (`rfq_id`),
  KEY `idx_supplier` (`supplier_enterprise_id`,`status`),
  CONSTRAINT `fk_bid_cand` FOREIGN KEY (`candidate_id`) REFERENCES `match_candidate`(`id`)
) ENGINE=InnoDB COMMENT='应标方案（报价仅该需求单采购商可见 —— 应用层强制过滤）';

-- F2. 应标版本历史（规则8：入围前任意修改，保留全部版本）
DROP TABLE IF EXISTS `bid_version`;
CREATE TABLE `bid_version` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `bid_id`     BIGINT UNSIGNED NOT NULL,
  `version_no` INT NOT NULL COMMENT '版本号 V1/V2/V3…',
  `snapshot_json` JSON NOT NULL COMMENT '该版本完整快照（方案+参数响应+阶梯报价+交期）',
  `change_note` VARCHAR(255) DEFAULT NULL COMMENT '修改说明',
  `created_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '操作人',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bid_version` (`bid_id`,`version_no`),
  CONSTRAINT `fk_bv_bid` FOREIGN KEY (`bid_id`) REFERENCES `bid`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='应标版本历史（V1→V2→V3 全程留痕）';

-- F3. 应标参数逐项响应（满足/偏离，方案对比页数据源 BUY-13）
DROP TABLE IF EXISTS `bid_param_response`;
CREATE TABLE `bid_param_response` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `bid_id`      BIGINT UNSIGNED NOT NULL,
  `rfq_param_id` BIGINT UNSIGNED NOT NULL COMMENT '对应的需求参数',
  `response`    VARCHAR(10) NOT NULL COMMENT 'satisfy满足 deviate偏离',
  `response_value` VARCHAR(128) DEFAULT NULL COMMENT '响应值，如 3.5A / ≤35mΩ',
  `deviation_note` VARCHAR(500) DEFAULT NULL COMMENT '偏离说明（含补救方案）',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bid_param` (`bid_id`,`rfq_param_id`),
  CONSTRAINT `fk_bpr_bid` FOREIGN KEY (`bid_id`) REFERENCES `bid`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='应标参数逐项响应（对比页满足/偏离高亮数据源）';

-- F4. 阶梯报价（SUP-14：样品价/批量阶梯价）
DROP TABLE IF EXISTS `bid_price_tier`;
CREATE TABLE `bid_price_tier` (
  `id`        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `bid_id`    BIGINT UNSIGNED NOT NULL,
  `min_qty`   INT NOT NULL COMMENT '起订量门槛',
  `price`     DECIMAL(12,4) NOT NULL COMMENT '单价',
  `tax_included` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否含税',
  `currency`  CHAR(3) NOT NULL DEFAULT 'CNY',
  `sort`      INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_bid` (`bid_id`),
  CONSTRAINT `fk_tier_bid` FOREIGN KEY (`bid_id`) REFERENCES `bid`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='阶梯报价（保密：仅该需求单采购商可读）';

-- F5. 澄清问答（SUP-13：问答对所有候选可见，禁止披露报价）
DROP TABLE IF EXISTS `clarification`;
CREATE TABLE `clarification` (
  `id`           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`       BIGINT UNSIGNED NOT NULL,
  `candidate_id` BIGINT UNSIGNED NOT NULL COMMENT '提问的候选（供应商）',
  `question`     VARCHAR(1000) NOT NULL,
  `answer`       VARCHAR(2000) DEFAULT NULL,
  `answered_by`  BIGINT UNSIGNED DEFAULT NULL COMMENT '回答人（采购商）',
  `answered_at`  DATETIME DEFAULT NULL,
  `risk_flag`    TINYINT(1) NOT NULL DEFAULT 0 COMMENT '风控标记：疑似披露报价/导流（TRU-04检测）',
  `created_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rfq` (`rfq_id`),
  CONSTRAINT `fk_cla_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='澄清问答（对所有候选供应商公开，信息公平）';

-- ============================================================================
-- G. 定标与交付履约
-- ============================================================================

-- G1. 定标记录（规则9 / BUY-15/17：不可篡改，长期留档可追溯）
DROP TABLE IF EXISTS `award_record`;
CREATE TABLE `award_record` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`        BIGINT UNSIGNED NOT NULL,
  `supplier_enterprise_id` BIGINT UNSIGNED NOT NULL COMMENT '中选供应商',
  `bid_id`        BIGINT UNSIGNED NOT NULL COMMENT '中标的应标方案',
  `final_price`   DECIMAL(12,4) NOT NULL COMMENT '最终成交价格',
  `final_qty`     INT NOT NULL COMMENT '成交数量',
  `bid_snapshot_json` JSON NOT NULL COMMENT '应标方案完整快照（定标时刻固化）',
  `decided_by`    BIGINT UNSIGNED NOT NULL COMMENT '决策操作人',
  `decided_at`    DATETIME NOT NULL COMMENT '决策时间',
  `record_hash`   CHAR(64) NOT NULL COMMENT '记录SHA-256哈希（防篡改校验）',
  `contact_unlocked` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '双方联系方式是否已互留',
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rfq` (`rfq_id`),
  KEY `idx_supplier` (`supplier_enterprise_id`),
  CONSTRAINT `fk_award_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`)
) ENGINE=InnoDB COMMENT='定标记录（不可篡改，采购档案追溯与审计数据源）';

-- G2. 交付异议/申诉（SUP-16/BUY-18 异议通道 + OPS 仲裁）
DROP TABLE IF EXISTS `delivery_dispute`;
CREATE TABLE `delivery_dispute` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `batch_id`   BIGINT UNSIGNED NOT NULL COMMENT '关联交付批次',
  `initiator_enterprise_id` BIGINT UNSIGNED NOT NULL COMMENT '发起方',
  `reason`     VARCHAR(500) NOT NULL COMMENT '异议原因',
  `evidence_json` JSON DEFAULT NULL COMMENT '证据材料URL数组',
  `status`     VARCHAR(20) NOT NULL DEFAULT 'open' COMMENT 'open待处理 arbitrating仲裁中 resolved已裁决',
  `arbitration_result` VARCHAR(1000) DEFAULT NULL COMMENT '平台裁决结果',
  `arbitrated_by` BIGINT UNSIGNED DEFAULT NULL COMMENT '仲裁运营ID',
  `arbitrated_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_batch` (`batch_id`),
  CONSTRAINT `fk_dispute_batch` FOREIGN KEY (`batch_id`) REFERENCES `rfq_delivery_batch`(`id`)
) ENGINE=InnoDB COMMENT='交付异议与平台仲裁';

-- ============================================================================
-- H. 站内沟通
-- ============================================================================

-- H1. 会话（IM-01：由"发起沟通"动态建立，与需求单关联归档）
DROP TABLE IF EXISTS `conversation`;
CREATE TABLE `conversation` (
  `id`      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfq_id`  BIGINT UNSIGNED NOT NULL COMMENT '关联需求单',
  `buyer_enterprise_id`    BIGINT UNSIGNED NOT NULL,
  `supplier_enterprise_id` BIGINT UNSIGNED NOT NULL,
  `status`  VARCHAR(20) NOT NULL DEFAULT 'active' COMMENT 'active进行中 archived已归档',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_message_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_rfq_pair` (`rfq_id`,`buyer_enterprise_id`,`supplier_enterprise_id`),
  KEY `idx_buyer` (`buyer_enterprise_id`),
  KEY `idx_supplier` (`supplier_enterprise_id`),
  CONSTRAINT `fk_conv_rfq` FOREIGN KEY (`rfq_id`) REFERENCES `rfq`(`id`)
) ENGINE=InnoDB COMMENT='站内会话（发起几家显示几个会话）';

-- H2. 消息（IM-03：达成合作意向前手机号/微信自动打码）
DROP TABLE IF EXISTS `message`;
CREATE TABLE `message` (
  `id`              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `conversation_id` BIGINT UNSIGNED NOT NULL,
  `sender_user_id`  BIGINT UNSIGNED NOT NULL,
  `sender_enterprise_id` BIGINT UNSIGNED NOT NULL COMMENT '发送方企业（冗余，便于隔离查询）',
  `msg_type`        VARCHAR(10) NOT NULL DEFAULT 'text' COMMENT 'text文本 image图片 file文件',
  `content`         TEXT NOT NULL COMMENT '消息内容（敏感信息已脱敏存储）',
  `file_url`        VARCHAR(255) DEFAULT NULL COMMENT '文件地址（图纸带动态水印 IM-02）',
  `is_masked`       TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否命中脱敏（手机号/微信号被打码）',
  `is_read`         TINYINT(1) NOT NULL DEFAULT 0,
  `created_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_conv_time` (`conversation_id`,`created_at`),
  CONSTRAINT `fk_msg_conv` FOREIGN KEY (`conversation_id`) REFERENCES `conversation`(`id`) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='站内消息（脱敏存储，操作留痕）';

-- ============================================================================
-- I. 新产品与运营端
-- ============================================================================

-- I1. 新产品上传（前端「其他非标」通道：类目未覆盖的供应能力登记）
DROP TABLE IF EXISTS `new_product`;
CREATE TABLE `new_product` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `enterprise_id` BIGINT UNSIGNED NOT NULL,
  `product_name`  VARCHAR(128) NOT NULL,
  `category_id`   BIGINT UNSIGNED DEFAULT NULL COMMENT '所属类目（可挂"其他非标"）',
  `monthly_capacity` VARCHAR(32) DEFAULT NULL COMMENT '月产能',
  `moq`           VARCHAR(32) DEFAULT NULL COMMENT '最小起订量',
  `lead_time`     VARCHAR(64) DEFAULT NULL COMMENT '典型交期',
  `params_json`   JSON DEFAULT NULL COMMENT '技术参数 [{name,value,unit,is_key}...]（关键参数=供应侧能力承诺）',
  `images_json`   JSON DEFAULT NULL COMMENT '图片示例 [{type:主图/细节/场景,url}...]（公开展示自动加水印）',
  `scene_desc`    TEXT DEFAULT NULL COMMENT '应用场景介绍',
  `scene_tags_json` JSON DEFAULT NULL COMMENT '适用行业标签数组',
  `audit_status`  VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending审核中 approved已通过（进入展示与匹配池） rejected已驳回',
  `audited_by`    BIGINT UNSIGNED DEFAULT NULL,
  `audited_at`    DATETIME DEFAULT NULL,
  `reject_reason` VARCHAR(255) DEFAULT NULL,
  `created_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ent_status` (`enterprise_id`,`audit_status`),
  CONSTRAINT `fk_np_ent` FOREIGN KEY (`enterprise_id`) REFERENCES `enterprise`(`id`)
) ENGINE=InnoDB COMMENT='新产品上传（其他非标通道，审核后进入匹配池）';

-- I2. 运营审核任务队列（OPS-01/02：企业认证/资质/需求质检/新产品统一队列）
DROP TABLE IF EXISTS `audit_task`;
CREATE TABLE `audit_task` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `task_type`   VARCHAR(32) NOT NULL COMMENT 'enterprise_cert企业认证 cert资质认证 rfq_check需求质检 new_product新产品 member_approval成员审批',
  `target_id`   BIGINT UNSIGNED NOT NULL COMMENT '审核对象ID',
  `enterprise_id` BIGINT UNSIGNED DEFAULT NULL COMMENT '相关企业',
  `priority`    VARCHAR(10) NOT NULL DEFAULT 'normal' COMMENT 'high/normal/low',
  `status`      VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending待审 processing审核中 approved通过 rejected驳回',
  `auditor_id`  BIGINT UNSIGNED DEFAULT NULL COMMENT '审核运营ID',
  `audit_result` VARCHAR(500) DEFAULT NULL COMMENT '审核结论（核验记录留痕 OPS-01）',
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `finished_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_type_status` (`task_type`,`status`),
  KEY `idx_target` (`task_type`,`target_id`)
) ENGINE=InnoDB COMMENT='运营审核任务队列（统一审核工作台）';

-- I3. 站内通知（SUP-10推送/应标动态/交付提醒/审批结果）
DROP TABLE IF EXISTS `notification`;
CREATE TABLE `notification` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`    BIGINT UNSIGNED NOT NULL COMMENT '接收人',
  `notice_type` VARCHAR(32) NOT NULL COMMENT 'match_push匹配推送 bid_update应标动态 shortlist入围 delivery_remind交付提醒 approval审批结果 system系统',
  `title`      VARCHAR(128) NOT NULL,
  `content`    VARCHAR(1000) DEFAULT NULL,
  `ref_type`   VARCHAR(32) DEFAULT NULL COMMENT '关联对象类型：rfq/bid/batch…',
  `ref_id`     BIGINT UNSIGNED DEFAULT NULL,
  `channel`    VARCHAR(20) NOT NULL DEFAULT 'site' COMMENT 'site站内 sms短信 email邮件（通知偏好）',
  `is_read`    TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_user_read` (`user_id`,`is_read`,`created_at`)
) ENGINE=InnoDB COMMENT='站内通知中心';

-- I4. 操作日志（安全合规：操作留痕≥3年）
DROP TABLE IF EXISTS `operation_log`;
CREATE TABLE `operation_log` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`     BIGINT UNSIGNED DEFAULT NULL,
  `enterprise_id` BIGINT UNSIGNED DEFAULT NULL,
  `module`      VARCHAR(32) NOT NULL COMMENT '模块：rfq/bid/award/delivery/profile/cert/admin…',
  `action`      VARCHAR(64) NOT NULL COMMENT '操作：create/submit/modify/lock/award/confirm…',
  `target_id`   BIGINT UNSIGNED DEFAULT NULL,
  `detail_json` JSON DEFAULT NULL COMMENT '操作详情快照',
  `ip`          VARCHAR(45) DEFAULT NULL,
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_user_time` (`user_id`,`created_at`),
  KEY `idx_module_target` (`module`,`target_id`)
) ENGINE=InnoDB COMMENT='操作日志（定标/锁定/审批等关键动作留痕≥3年）';

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================================
-- 初始化数据：匹配引擎全局默认规则（ENG-02 五维权重）
-- ============================================================================
INSERT INTO `match_rule_config`
  (`category_id`,`weight_param`,`weight_craft`,`weight_capacity`,`weight_cert`,`weight_credit`,`push_threshold`,`pool_min`,`pool_max`,`weekly_push_limit`)
VALUES
  (NULL, 0.40, 0.20, 0.15, 0.15, 0.10, 60.00, 8, 15, 20);

-- 初始化数据：一级类目（与前端首页"覆盖类目"一致）
INSERT INTO `category` (`parent_id`,`level`,`name`,`demand_heat`,`sort`) VALUES
  (0,1,'连接器',1204,1),
  (0,1,'精密结构件',862,2),
  (0,1,'特种线缆',415,3),
  (0,1,'磁性元件',233,4),
  (0,1,'屏蔽件',187,5),
  (0,1,'其他非标',0,99);

-- ============================================================================
-- 脚本结束：共 34 张表
-- ============================================================================
