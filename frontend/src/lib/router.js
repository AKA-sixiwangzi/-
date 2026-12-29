import { canStudy } from './course-access.js'
import { createRouter, createWebHashHistory } from 'vue-router'
import { session, loadMe, toast, demo } from './api.js'
import Home from '../views/Home.vue'
import Courses from '../views/Courses.vue'
import Player from '../views/Player.vue'
import Paths from '../views/Paths.vue'
import Plans from '../views/Plans.vue'
import Exams from '../views/Exams.vue'
import Attempt from '../views/Attempt.vue'
import Results from '../views/Results.vue'
import Creator from '../views/Creator.vue'
import Teaching from '../views/Teaching.vue'
import Assessments from '../views/Assessments.vue'
import Reviews from '../views/Reviews.vue'
import Warnings from '../views/Warnings.vue'
import Company from '../views/Company.vue'
import Users from '../views/Users.vue'
import Messages from '../views/Messages.vue'
import Settings from '../views/Settings.vue'
import Login from '../views/Login.vue'
import LearningRequests from '../views/LearningRequests.vue'
import OfflineTraining from '../views/OfflineTraining.vue'
import TeachingPlans from '../views/TeachingPlans.vue'
import Portal from '../views/Portal.vue'
import Needs from '../views/Needs.vue'
import Archive from '../views/Archive.vue'
import Categories from '../views/Categories.vue'
import Faculty from '../views/Faculty.vue'
import AcademyScores from '../views/AcademyScores.vue'
import { h } from 'vue'
function campus(review,original) {
  return { render() { return h(session.mode==='demo'?review:original) } }
}
const routes = [
  { path: '/dashboard', component: Home, meta: {title:'学习工作台', review:true} },
  { path: '/study', component: Portal, meta: {title:'我的学习', review:true} },
  { path: '/intro/:id', component: Portal, meta: {title:'课程介绍', review:true} },
  { path: '/scores', component: AcademyScores, meta: {title:'学习积分榜', review:true},
    beforeEnter: to => ['teacher','rate'].includes(to.query.tab) ? {path:'/faculty',query:to.query} : true },
  { path: '/faculty', component: Faculty, meta: {title:'师资中心', review:true} },
  { path: '/manage/categories', component: Categories, meta: {title:'课程分类管理', roles:['ADMIN'], review:true} },
  { path: '/archive', component: Archive, meta: {title:'全部课程与版本', roles:['ADMIN'], review:true} },
  { path: '/needs', component: Needs, meta: {title:'新课需求', review:true} },
  { path: '/', component: campus(Portal,Home), meta: { title: '学习工作台' } },
  { path: '/courses', component: campus(Portal,Courses), meta: { title: '课程中心' } },
  { path: '/courses/:id', component: Player, meta: { title: '课程学习' } },
  { path: '/paths', component: Paths, meta: { title: '我的成长路线' } },
  { path: '/plans', component: Plans, meta: { title: '培训计划' } },
  { path: '/offline-training', component: OfflineTraining, meta: { title: '线下培训' } },
  { path: '/teaching/plans', component: TeachingPlans, meta: { title: '计划跟进看板' } },
  { path: '/exams', component: Exams, meta: { title: '考试中心' } },
  { path: '/attempt/:id', component: Attempt, meta: { title: '在线考试' } },
  { path: '/results', component: Results, meta: { title: '我的培训成果' } },
  { path: '/creation', component: Creator, meta: { title: '我的课程创作' } },
  {
    path: '/teaching',
    component: Teaching,
    meta: { title: '授课工作台', roles: ['INSTRUCTOR', 'ADMIN'] },
  },
  {
    path: '/assessment',
    component: Assessments,
    meta: { title: '题库与考试管理', roles: ['INSTRUCTOR', 'ADMIN'] },
  },
  { path: '/manage/plans', component: Plans, meta: { title: '培训计划管理', roles: ['ADMIN'] } },
  { path: '/manage/paths', component: Paths, meta: { title: '成长路线管理', roles: ['ADMIN', 'MANAGER'] } },
  {
    path: '/learning-requests',
    component: LearningRequests,
    meta: { title: '加课需求与授权', roles: ['ADMIN', 'MANAGER'] },
  },
  { path: '/reviews', component: Reviews, meta: { title: '课程审核', roles: ['ADMIN'] } },
  { path: '/warnings', component: Warnings, meta: { title: '预警中心', roles: ['ADMIN'] } },
  {
    path: '/company',
    component: Company,
    meta: { title: '公司培训看板', roles: ['ADMIN', 'MANAGER'] },
  },
  { path: '/users', component: Users, meta: { title: '组织与人员', roles: ['ADMIN'] } },
  { path: '/messages', component: Messages, meta: { title: '消息中心' } },
  { path: '/settings', component: Settings, meta: { title: '运行与账户设置' } },
  { path: '/login', component: Login, meta: { title: '登录' } },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]
export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
})
router.beforeEach(async (to) => {
  if (!session.me)
    try {
      await loadMe()
    } catch (e) {
      toast(e.message, 'error')
    }
  if (to.path === '/login') return session.me ? (session.me.user?.must_change_password ? '/settings' : '/') : true
  if (!session.me) return '/login'
  if (session.mode === 'api' && session.me.user?.must_change_password && to.path !== '/settings') return '/settings'
  if (to.meta.review && session.mode!=='demo') return '/'
  if (session.mode === 'demo' && /^\/(courses|intro)\//.test(to.path)) {
    const state = demo.read()
    const courseId = Number(to.params.id)
    const c = state.courses.find(c => c.id === courseId)
    const preview = c && (session.me.roles.includes('ADMIN') || c.owner_id === session.demoId)
    if (!c || (!preview && !canStudy(state, session.demoId, c))) {
      toast('课程未开放或没有学习权限', 'error')
      return { path: '/courses', replace: true }
    }
    if (to.path.startsWith('/courses/') && c.status === 'PUBLISHED' && c.elective &&
        !(preview && to.query.preview === '1') &&
        !state.enrollments.some(e => e.user_id === session.demoId && e.course_id === c.id)) {
      demo.dispatch('/courses/' + c.id + '/join', {method:'POST', userId:session.demoId})
    }
  }
  if (to.meta.roles && !to.meta.roles.some((r) => session.me.roles.includes(r))) {
    toast('当前身份无权访问该工作区', 'error')
    return '/'
  }
  return true
})
