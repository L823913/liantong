import axios from 'axios'
import { ElMessage } from 'element-plus'
import router from '../router'

// axios 实例：统一 baseURL、token 注入、错误提示
const api = axios.create({ baseURL: '/api', timeout: 10000 })

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('lt_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (res) => res.data,
  (err) => {
    const resp = err.response
    const msg = resp?.data?.message || '网络异常，请稍后重试'
    // 401：登录失效，清理并回登录页
    if (resp?.status === 401 && router.currentRoute.value.name !== 'login') {
      localStorage.removeItem('lt_token')
      router.push({ name: 'login' })
    }
    // 业务错误统一抛出，由页面决定如何展示（登录/注册页需要内联展示）
    return Promise.reject({ status: resp?.status, message: msg, _silent: true })
  }
)

export default api
export { ElMessage }
