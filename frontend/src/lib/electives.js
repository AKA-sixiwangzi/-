// Approved open-enrolment examples for the offline review. Other courses stay restricted.
const electives = [
  ['光伏电站 · 从阳光到电能','能源技术','solar',
   '沿着一度电的路径，认识光伏组件、逆变器和电网的分工。',[
    ['01　阳光如何变成电','光伏电池将光能转成直流电。多个电池片构成组件，多个组件按设计串联组成组串。光照、温度与遮挡都会改变输出。同一时刻比较两个组串，要先核对朝向与装机容量。'],
    ['02　从直流到交流','逆变器将直流电转换成可并网的交流电。运行看板上，功率 kW 表示某一时刻的输出，电量 kWh 表示一段时间内的累计产出。某设备以 20 kW 稳定运行半小时，累计电量是 10 kWh。'],
    ['03　读懂发电曲线','晴朗天气下输出通常随光照先升后降。对异常波动应先核实数据采集与天气，再比较同区域、相同条件下其他设备的曲线，做好记录并转交授权运维人员。']]],
  ['Excel 数据分析与报表实战','数字化技能','data',
   '从原始台账到部门月报，掌握清洗、汇总和核对数据的方法。',[
    ['01　整理原始台账','保留原始文件，在副本中确认每一行代表什么业务记录。日期列统一格式，工号和合同号按文本保存。先标记异常再决定是否合并，切勿仅按姓名删除重复记录。'],
    ['02　汇总与交叉核对','将部门拖入数据透视表的行区域，月份放列区域，金额放值区域并确认汇总方式是求和。用明细总额核对透视表总额，再抽查一组部门明细。']]],
  ['把问题说清楚的汇报方法','通用能力','speak',
   '用结论、证据和下一步行动组织一次简明的工作汇报。',[
    ['01　先讲决策点','向听众说明需要决定什么、最晚何时决定以及你的建议。示例：请在周三前确认是否增加一场培训，建议增加 20 个名额。'],
    ['02　让数字支持结论','补充数据范围与来源。例如已有 52 人报名，当前教室只能容纳 35 人，新增场次可以覆盖剩余 17 人。最后明确谁负责预订、谁负责通知和反馈时间。']]],
  ['质量管理 · 从异常到改善','岗位进阶','quality',
   '通过现场案例练习问题描述、原因验证和后续跟踪。',[
    ['01　还原事实','记录异常发生时间、批次、影响范围、预期标准与实际值。在没有证据时把原因作为待验证的假设，避免把推测写成结论。'],
    ['02　验证改善效果','指定责任人和检查日期，在相同条件下比较改善前后的指标。记录样本量、未解决的问题和复发时的联络方式。']]],
  ['信息安全与办公资料保护','安全生产','privacy',
   '识别敏感资料，检查文件共享范围，规范外发和归档。',[
    ['01　发送前的检查','按公司制度识别信息级别。核对收件人、附件版本、工作表隐藏列和批注，按最小必要范围共享，使用组织批准的传输渠道。'],
    ['02　共享后的管理','为临时协作设置到期时间。项目结束后核查共享名单并按规定归档，发现误发及时报告并通过批准方式撤回访问。']]],
]
export function enrichAcademy(s) {
  if (s.academyReady) return s
  s.academyReady = true
  const next = xs => Math.max(0, ...xs.map(x=>x.id)) + 1
  electives.forEach(([title,category,tone,description,chapters])=>{
    const id = next(s.courses)
    s.courses.push({id,title,category,tone,description,owner_id:8,status:'PUBLISHED',badge:'自主选修',elective:true})
    chapters.forEach(([title,content])=>s.materials.push({
      id:next(s.materials),course_id:id,material_type:'TEXT',required:true,title,content,asset_id:null
    }))
  })
  s.assignments.push({id:next(s.assignments),course_id:1,title:'课后练习 · 岗位安全检查清单',instructions:'请写出本岗位在开始操作前需要核实的三项内容，以及发现异常时的报告流程。'})
  s.assignments.push({id:next(s.assignments),course_id:2,title:'设计一条办公助手指令',instructions:'以不含公司敏感信息的场景为例，写明任务目标、输入资料与输出要求。请附上核对结果的方法。'})
  // Seeded completed video courses must have the corresponding playback evidence.
  for (const e of s.enrollments.filter(x=>x.completed)) {
    for (const l of s.lessons.filter(l=>l.course_id===e.course_id)) {
      if (!s.segments.some(v=>v.user_id===e.user_id&&v.lesson_id===l.id))
        s.segments.push({user_id:e.user_id,lesson_id:l.id,start:0,end:l.duration_seconds,session:'seed',valid:true})
    }
  }
  return s
}
