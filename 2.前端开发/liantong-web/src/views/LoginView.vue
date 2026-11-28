<template>
  <div class="auth-wrap">
    <!-- 左侧品牌区（商务深蓝 · 链通供应链叙事） -->
    <div class="brand">
      <div class="brand-inner">
        <div class="logo-row">
          <div class="logo-mark">链</div>
          <div class="logo-name">链通 <small>LINKPASS</small></div>
        </div>
        <h1>非标件采购，<br />先证明<em>做得到</em>，再谈价格。</h1>
        <p class="lead">能力画像 + 参数硬匹配 + 双向选择。报价仅你可见，交付按批次留痕，定标记录不可篡改。</p>
        <ul class="points">
          <li>硬性参数一票否决，候选池只推真正做得出的工厂</li>
          <li>供应商报价仅本单采购商可见，供应商之间互不可见</li>
          <li>分批交付按批次判定提前 / 准时 / 延迟，沉淀履约信誉</li>
        </ul>
        <div class="stats">
          <div><b>512</b><span>已认证供应商</span></div>
          <div><b>83%</b><span>候选池命中率</span></div>
          <div><b>2,847</b><span>累计撮合需求单</span></div>
        </div>
      </div>
    </div>

    <!-- 右侧表单区 -->
    <div class="panel">
      <div class="box">
        <h2>{{ title }}</h2>
        <p class="sub">企业账号登录 · 平台不开放自由注册，账号须经企业管理员审批</p>

        <!-- 登录 / 注册切换 -->
        <el-tabs v-if="!pending" v-model="tab" class="tabs" @tab-change="clearErr">
          <el-tab-pane label="登录" name="login" />
          <el-tab-pane label="注册申请" name="register" />
        </el-tabs>

        <!-- ============ 登录 ============ -->
        <el-form v-if="!pending && tab === 'login'" :model="loginForm" size="large" @submit.prevent>
          <el-form-item>
            <el-input v-model="loginForm.enterpriseName" placeholder="企业名称（须与营业执照一致）" :prefix-icon="OfficeBuilding" />
          </el-form-item>
          <el-form-item>
            <el-input v-model="loginForm.account" placeholder="账户（手机号 / 企业账号）" :prefix-icon="User" />
          </el-form-item>
          <el-form-item>
            <el-input v-model="loginForm.password" type="password" show-password placeholder="密码" :prefix-icon="Lock" @keyup.enter="doLogin" />
          </el-form-item>
          <el-alert v-if="errMsg" :title="errMsg" type="error" :closable="false" class="err" />
          <el-button type="primary" size="large" class="full" :loading="loading" @click="doLogin">登录 →</el-button>
        </el-form>

        <!-- ============ 注册申请 ============ -->
        <el-form v-if="!pending && tab === 'register'" :model="regForm" size="large" @submit.prevent>
          <el-form-item>
            <el-input v-model="regForm.enterpriseName" placeholder="企业名称（须与营业执照一致）" :prefix-icon="OfficeBuilding" />
          </el-form-item>
          <div class="grid2">
            <el-form-item>
              <el-input v-model="regForm.realName" placeholder="员工姓名" :prefix-icon="User" />
            </el-form-item>
            <el-form-item>
              <el-input v-model="regForm.department" placeholder="所属部门（如 采购部）" />
            </el-form-item>
          </div>
          <div class="grid2">
            <el-form-item>
              <el-input v-model="regForm.position" placeholder="人员岗位（如 采购工程师）" />
            </el-form-item>
            <el-form-item>
              <el-input v-model="regForm.account" placeholder="账户（手机号）" :prefix-icon="Iphone" />
            </el-form-item>
          </div>
          <div class="grid2">
            <el-form-item>
              <el-input v-model="regForm.password" type="password" show-password placeholder="密码（8-20 位）" :prefix-icon="Lock" />
            </el-form-item>
            <el-form-item>
              <el-input v-model="regForm.confirm" type="password" show-password placeholder="确认密码" :prefix-icon="Lock" />
            </el-form-item>
          </div>
          <el-alert v-if="errMsg" :title="errMsg" type="error" :closable="false" class="err" />
          <el-button type="primary" size="large" class="full" :loading="loading" @click="doRegister">提交注册申请</el-button>
          <p class="alt">提交后须经<b>本企业管理员审批</b>通过，账户方可登录</p>
        </el-form>

        <!-- ============ 待审批状态 ============ -->
        <div v-if="pending" class="pending">
          <div class="clock">🕐</div>
          <h3>注册申请已提交，等待企业管理员审批</h3>
          <p>审批通过后即可登录。审批完成前，该账户无法登录平台。</p>
          <el-steps :active="1" align-center class="steps">
            <el-step title="提交申请" description="填写企业与个人信息" />
            <el-step title="管理员审批" description="企业管理层核实批准" />
            <el-step title="开通登录" description="账户正式生效" />
          </el-steps>
          <el-button class="full" size="large" @click="backToLogin">返回登录</el-button>
        </div>

        <div class="note">
          ⓘ <b>准入限制：</b>每个账号必须挂靠真实企业（工商数据核验），注册申请必须经本企业管理层审批通过后方可登录。企业首位注册人自动成为管理员。
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { OfficeBuilding, User, Lock, Iphone } from '@element-plus/icons-vue'
import api from '../api'

const router = useRouter()
const tab = ref('login')
const pending = ref(false)
const loading = ref(false)
const errMsg = ref('')

const loginForm = ref({ enterpriseName: '', account: '', password: '' })
const regForm = ref({ enterpriseName: '', realName: '', department: '', position: '', account: '', password: '', confirm: '' })

const title = computed(() => (pending.value ? '注册申请' : tab.value === 'login' ? '登录链通' : '注册申请'))
const clearErr = () => (errMsg.value = '')

async function doLogin() {
  errMsg.value = ''
  const f = loginForm.value
  if (!f.enterpriseName || !f.account || !f.password) {
    errMsg.value = '请填写企业名称、账户与密码'
    return
  }
  loading.value = true
  try {
    const res = await api.post('/auth/login', f)
    localStorage.setItem('lt_token', res.data.token)
    localStorage.setItem('lt_user', JSON.stringify({ user: res.data.user, enterprise: res.data.enterprise }))
    router.push({ name: 'home' })
  } catch (e) {
    errMsg.value = e.message
  } finally {
    loading.value = false
  }
}

async function doRegister() {
  errMsg.value = ''
  const f = regForm.value
  if (!f.enterpriseName || !f.realName || !f.department || !f.position || !f.account || !f.password) {
    errMsg.value = '请完整填写所有必填项'
    return
  }
  if (f.password !== f.confirm) {
    errMsg.value = '两次输入的密码不一致'
    return
  }
  loading.value = true
  try {
    const res = await api.post('/auth/register', f)
    if (res.data.needApproval) {
      pending.value = true
    } else {
      // 企业首位成员：直接可用，预填账号切到登录
      loginForm.value = { enterpriseName: f.enterpriseName, account: f.account, password: '' }
      tab.value = 'login'
      errMsg.value = ''
      ElMessage.success(res.message)
    }
  } catch (e) {
    errMsg.value = e.message
  } finally {
    loading.value = false
  }
}

function backToLogin() {
  pending.value = false
  tab.value = 'login'
  loginForm.value.account = regForm.value.account
  loginForm.value.enterpriseName = regForm.value.enterpriseName
}
</script>

<style scoped>
.auth-wrap { display: grid; grid-template-columns: 1.1fr 1fr; min-height: 100vh; }
/* 左侧品牌区 */
.brand { background: linear-gradient(155deg, #0e2f52 0%, #13416f 100%); color: #fff; display: flex; align-items: center; position: relative; overflow: hidden; }
.brand::before { content: ''; position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.05) 1px, transparent 1px); background-size: 40px 40px; }
.brand-inner { position: relative; padding: 56px; max-width: 540px; margin: 0 auto; }
.logo-row { display: flex; align-items: center; gap: 10px; }
.logo-mark { width: 34px; height: 34px; background: #fff; color: #0e2f52; border-radius: 4px; display: grid; place-items: center; font-weight: 900; }
.logo-name { font-weight: 900; font-size: 18px; }
.logo-name small { font-family: monospace; font-weight: 500; font-size: 10px; color: #8fb4de; letter-spacing: 2px; margin-left: 4px; }
h1 { font-size: 32px; font-weight: 900; line-height: 1.4; margin: 24px 0 14px; letter-spacing: 1px; text-shadow: 0 2px 0 rgba(4,42,72,.5), 0 12px 28px rgba(0,0,0,.35); }
h1 em { font-style: normal; color: #7dd3fc; }
.lead { color: #b9cde4; font-size: 14.5px; }
.points { margin: 26px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 12px; font-size: 13.5px; color: #dce8f5; }
.points li::before { content: '◎'; color: #7dd3fc; margin-right: 10px; }
.stats { display: flex; gap: 34px; margin-top: 36px; padding-top: 22px; border-top: 1px solid rgba(255,255,255,.14); }
.stats b { font-family: monospace; font-size: 24px; display: block; }
.stats span { font-size: 12px; color: #8fb4de; }
/* 右侧表单区 */
.panel { display: flex; align-items: center; justify-content: center; padding: 40px 32px; background: #f8fafc; }
.box { width: 440px; max-width: 100%; }
h2 { font-size: 22px; font-weight: 900; color: #0f172a; }
.sub { font-size: 13px; color: #64748b; margin: 4px 0 16px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
.full { width: 100%; }
.err { margin-bottom: 14px; }
.alt { text-align: center; font-size: 12.5px; color: #64748b; margin-top: 12px; }
.note { font-size: 12px; color: #334155; background: #fff; border: 1px dashed #c7d2de; border-radius: 4px; padding: 11px 13px; margin-top: 18px; line-height: 1.7; }
/* 待审批 */
.pending { text-align: center; padding: 8px 0; }
.clock { font-size: 40px; }
.pending h3 { font-size: 17px; font-weight: 900; margin: 10px 0 6px; color: #0f172a; }
.pending p { font-size: 13px; color: #64748b; margin-bottom: 20px; }
.steps { margin-bottom: 24px; }
@media (max-width: 960px) { .auth-wrap { grid-template-columns: 1fr; } .brand { display: none; } }
</style>
