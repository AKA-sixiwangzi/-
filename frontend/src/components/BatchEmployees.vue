<script setup>
import { ref, computed } from 'vue'
import { demo, session, toast } from '../lib/api.js'
import { headers, checkEmployees, addEmployees, readEmployeeSheet } from '../lib/employee-import.js'
import templateUrl from '../../../sys/docs/v2/员工批量建号模板.xlsx?url'
import Modal from './Modal.vue'
import Icon from './Icon.vue'

const emit = defineEmits(['close', 'saved'])
const input = ref(''), preview = ref([]), error = ref(''), reading = ref(false)
const failures = computed(() => preview.value.filter((row) => row.error))
const sample = [
  headers,
  ['000201', '陈星', '总经办', '综合岗', '文档归档', '初级', '1'],
  ['000202', '赵宁', '运营管理部', '专业岗', '设备点检', '中级', '2'],
].map((row) => row.join('\t')).join('\n')
function reset() {
  error.value = ''
  preview.value = []
}
async function read(file) {
  if (!file || reading.value) return
  reading.value = true
  input.value = ''
  reset()
  try {
    input.value = await readEmployeeSheet(file)
    check()
  } catch (e) {
    error.value = e instanceof RangeError || e instanceof TypeError
      ? '无法解析模板，请复制 Excel 中的七列数据粘贴到下方。' : e.message
  } finally {
    reading.value = false
  }
}
function check() {
  reset()
  try {
    preview.value = checkEmployees(input.value, demo.read())
  } catch (e) {
    error.value = e.message
  }
}
function submit() {
  if (session.mode !== 'demo') return
  try {
    const count = addEmployees(demo, session.me.user.id, input.value)
    toast('已创建 ' + count + ' 个演示账号，可用工号搜索核对。')
    emit('saved')
  } catch (e) {
    error.value = e.message
    preview.value = []
  }
}
</script>
<template>
  <Modal title="批量建号" wide @close="emit('close')">
    <p class="notice gold">仅限虚构数据。演示账号会保存在此浏览器中，不能用于正式登录，不显示或保存初始密码。</p>
    <div class="btn-row">
      <a class="btn small white" :href="templateUrl" download="员工批量建号模板.xlsx"><Icon name="download" :size="16" />下载 Excel 模板</a>
      <button class="text-link" :disabled="reading" @click="input = sample; reset()">填入示例</button>
    </div>
    <label class="drop" @dragover.prevent @drop.prevent="read($event.dataTransfer.files[0])">
      <Icon name="upload" />{{ reading ? '读取中…' : '点击或拖入填写好的 .xlsx 模板' }}
      <input type="file" aria-label="导入建号模板" accept=".xlsx" :disabled="reading" @change="read($event.target.files[0]); $event.target.value = ''" />
    </label>
    <label class="field">
      <span>也可从 Excel 直接粘贴七列，每批最多 500 人</span>
      <textarea v-model="input" :disabled="reading" rows="4" :placeholder="headers.join('　')" @input="reset" />
      <small>列顺序为工号、姓名、部门、岗位、岗位职责、职级、职等。工号按文本保留前导零，部门与职级须匹配当前字典。</small>
    </label>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <template v-if="preview.length">
      <p class="summary">共 {{ preview.length }} 人 · {{ failures.length ? failures.length + ' 行需要修正，整批未写入' : '预检通过，仅授予普通员工角色' }}</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>行号</th><th>校验</th><th v-for="h of headers" :key="h">{{ h }}</th></tr></thead>
          <tbody>
            <tr v-for="r of preview" :key="r.line">
              <td>{{ r.line }}</td>
              <td :class="{ invalid: r.error }">{{ r.error || '通过' }}</td>
              <td v-for="(h,i) in headers" :key="h">{{ r.fields[i] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <footer class="form-actions">
      <button class="btn white" @click="emit('close')">取消</button>
      <button v-if="preview.length && !failures.length" class="btn" @click="submit">确认创建 {{ preview.length }} 个账号</button>
      <button v-else class="btn" :disabled="!input.trim() || reading" @click="check">预检名单</button>
    </footer>
  </Modal>
</template>
<style scoped>
.drop { display:flex;align-items:center;justify-content:center;gap:10px;position:relative;
  border:1px dashed #7298d1;border-radius:8px;background:#f5f9ff;color:#003f98;
  padding:20px 10px;margin:16px 0;font-size:13px;text-align:center; }
.drop input { opacity:0;position:absolute;inset:0;width:100%;height:100%;cursor:pointer; }
.drop:focus-within { outline:2px solid #003f98; }
.summary,.error { margin:15px 0 10px;font-size:13px; }
.invalid { color:#a62f22; }
.table-wrap { max-height:240px; }
.table-wrap th { position:sticky;top:0;background:#f3f7fc; }
</style>
