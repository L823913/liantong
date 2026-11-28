<template>
  <div class="home">
    <!-- 顶栏 -->
    <header class="topbar">
      <div class="logo-row">
        <div class="logo-mark">链</div>
        <div class="logo-name">链通 <small>LINKPASS</small></div>
      </div>
      <div class="spacer" />
      <el-tag :type="isAdmin ? 'primary' : 'info'" effect="plain">{{ isAdmin ? '企业管理员' : roleText }}</el-tag>
      <span class="ent">{{ store.enterprise?.name }}</span>
      <span class="user">{{ store.user?.realName }} · {{ store.user?.department }}</span>
      <el-button size="small" @click="logout">退出登录</el-button>
    </header>

    <main class="main">
      <el-card class="welcome" shadow="never">
        <h2>欢迎回来，{{ store.user?.realName }}</h2>
        <p class="sub">
          {{ store.enterprise?.name }} ·
          信任等级 <el-tag size="small" type="primary">{{ store.enterprise?.trustLevel }}</el-tag>
          <el-tag v-if="store.enterprise?.certStatus === 'pending'" size="small" type="warning" style="margin-left:6px">企业认证待核验</el-tag>
        </p>
        <el-alert type="info" :closable="false"
          title="登录/注册已接入真实后端（Express + MySQL 链通1.0）。需求单、候选供应商等业务模块将在后续迭代接入。" />
      </el-card>

      <!-- 企业管理员：待审批成员 -->
      <el-card v-if="isAdmin" class="approval" shadow="never">
        <template #header>
          <div class="card-head">
            <b>成员注册审批</b>
            <el-button size="small" text type="primary" @click="loadPending">刷新</el-button>
          </div>
        </template>
        <el-table v-if="pendingList.length" :data="pendingList" size="default">
          <el-table-column prop="real_name" label="姓名" width="100" />
          <el-table-column prop="department" label="部门" width="120" />
          <el-table-column prop="position" label="岗位" width="140" />
          <el-table-column prop="account" label="账户" width="140" />
          <el-table-column label="申请时间">
            <template #default="{ row }">{{ formatTime(row.created_at) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="180">
            <template #default="{ row }">
              <el-button size="small" type="primary" :loading="row._loading" @click="approve(row, 'approve')">通过</el-button>
              <el-button size="small" type="danger" plain :loading="row._loading" @click="approve(row, 'reject')">驳回</el-button>
            </template>
          </el-table-column>
        </el-table>
        <el-empty v-else description="暂无待审批的注册申请" :image-size="70" />
      </el-card>
    </main>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import api from '../api'

const router = useRouter()
const store = JSON.parse(localStorage.getItem('lt_user') || '{}')
const pendingList = ref([])

const isAdmin = computed(() => !!store.user?.isEnterpriseAdmin)
const roleText = computed(() => ({ buyer: '采购员', seller: '销售员', tech: '技术员', readonly: '只读' }[store.user?.role] || store.user?.role))

async function loadPending() {
  if (!isAdmin.value) return
  try {
    const res = await api.get('/auth/pending')
    pendingList.value = res.data
  } catch (e) {
    ElMessage.error(e.message)
  }
}

async function approve(row, action) {
  row._loading = true
  try {
    const res = await api.post('/auth/approve', { userId: row.id, action })
    ElMessage.success(res.message)
    loadPending()
  } catch (e) {
    ElMessage.error(e.message)
  } finally {
    row._loading = false
  }
}

function formatTime(t) {
  return t ? new Date(t).toLocaleString('zh-CN', { hour12: false }) : ''
}

function logout() {
  localStorage.removeItem('lt_token')
  localStorage.removeItem('lt_user')
  router.push({ name: 'login' })
}

onMounted(loadPending)
</script>

<style scoped>
.home { min-height: 100vh; background: #f8fafc; }
.topbar { height: 56px; background: #fff; border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; gap: 14px; padding: 0 24px; }
.logo-row { display: flex; align-items: center; gap: 10px; }
.logo-mark { width: 30px; height: 30px; background: #0e2f52; color: #fff; border-radius: 4px; display: grid; place-items: center; font-weight: 900; }
.logo-name { font-weight: 900; }
.logo-name small { font-family: monospace; font-size: 10px; color: #64748b; letter-spacing: 2px; margin-left: 2px; }
.spacer { flex: 1; }
.ent { font-size: 13px; color: #334155; font-weight: 600; }
.user { font-size: 13px; color: #64748b; }
.main { max-width: 1000px; margin: 26px auto; padding: 0 24px; display: flex; flex-direction: column; gap: 18px; }
.welcome h2 { font-size: 20px; font-weight: 900; color: #0f172a; }
.sub { color: #64748b; font-size: 13.5px; margin: 8px 0 14px; }
.card-head { display: flex; justify-content: space-between; align-items: center; }
</style>
