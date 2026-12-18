<script setup>
import { computed } from 'vue'
import PowerScene from './PowerScene.vue'
const props=defineProps({course:Object})
const c=computed(()=>props.course)
</script>
<template>
<div class="lesson-cover" :class="'tone-'+c.tone">
 <PowerScene v-if="c.tone==='solar'" />
 <svg v-else viewBox="0 0 300 145" aria-hidden="true">
  <g v-if="c.tone==='ai'" transform="translate(150 74)">
   <ellipse v-for="i in 14" :key="i" :transform="'rotate('+i*13+')'" rx="101" ry="44" stroke="#b5defa" opacity=".38" fill="none"/>
   <g v-for="n in 3" :key="n" :transform="'translate(0 '+(28-n*13)+')'">
    <path d="M0-32L61 0V9L0 41L-61 9V0Z" fill="#2b66cc" stroke="#89d7ff"/>
    <path d="M0-32L61 0L0 32L-61 0Z" :fill="n===3?'#ddf8ff':'#699eff'"/>
   </g><text x="-24" y="2" fill="#173f96" transform="skewY(-9)" font-weight="800" font-size="36">AI</text>
   <circle cx="90" cy="-21" r="6" fill="#ffdb43"/><circle cx="-99" cy="22" r="3" fill="#fff"/>
  </g>
  <g v-else-if="c.tone==='safety'||c.tone==='privacy'" transform="translate(0 7)">
    <g stroke="#856429" opacity=".23" fill="none"><path d="M0 94L130 7L300 63M0 128L130 41L300 97M0 154L130 69L300 125"/><circle cx="150" cy="70" r="77"/></g>
    <path d="M51 126l96-48 102 35-96 35z" fill="#ba7718" opacity=".45"/>
    <path d="M77 90l13 -10Q92 29 147 17Q209 21 216 80L231 91Q143 133 77 90" fill="#fffcdf"/>
    <path d="M150 17Q202 17 216 80L231 91Q182 114 146 105Q219 92 177 49Z" fill="#f1cf6e"/>
    <path d="M76 89Q155 118 232 87V98Q150 132 76 99Z" fill="#113e69"/>
    <path d="M123 62Q121 21 143 12H162Q144 39 147 65Z" fill="#fffef4" stroke="#f8d965" stroke-width="2"/>
    <path d="M181 56L207 64V84Q204 103 181 114Q158 103 155 84V64Z" fill="#004a93"/><path d="M168 82l9 9 16-19" stroke="#fff" stroke-width="5" fill="none"/>
  </g>
  <g v-else-if="['team','speak'].includes(c.tone)">
    <circle cx="152" cy="88" r="74" fill="#fff" opacity=".14"/><circle cx="90" cy="36" r="15" fill="#ea9873"/>
    <path d="M67 34Q67 23 80 23H168Q180 23 180 34V78Q180 90 167 90H114L86 109V90H78Q67 90 67 79Z" fill="#fffbec"/>
    <circle v-for="n in 3" :key="n" :cx="72+n*24" cy="55" r="5" fill="#345284"/>
    <path d="M139 76Q139 67 149 67H229Q239 67 239 77V109Q239 118 229 118H220V133L198 118H149Q139 118 139 109Z" fill="#ffcc3d"/>
    <path d="M159 84H220M159 99H196" stroke="#173658" stroke-width="5"/>
  </g>
  <g v-else-if="c.tone==='data'||c.tone==='quality'">
    <path v-for="i in 6" :key="i" :d="'M0 '+i*25+'h300'" stroke="white" opacity=".25"/>
    <g v-for="(n,i) in [23,53,38,75,98]" :key="n"><rect :x="65+36*i" :y="131-n" width="25" :height="n" rx="3" :fill="i===4?'#ffcb0b':'#fff'" opacity=".85"/></g>
    <path d="M54 85L108 49L150 59L218 10M200 10H218V28" fill="none" stroke="#ffdb61" stroke-width="4"/>
  </g>
  <g v-else transform="rotate(-12 151 76)">
    <rect x="95" y="25" width="124" height="109" rx="9" fill="#4165b1"/>
    <path d="M88 29L99 18H227L216 33H88Z" fill="#e0edfa"/>
    <rect x="77" y="26" width="131" height="106" rx="6" fill="#fffdf5"/>
    <path d="M94 26V132" stroke="#9dbad6" stroke-width="3"/>
    <path d="M112 48H185M112 63H164M112 78H176" stroke="#6897c2" stroke-width="5"/>
    <path d="M160 106L231 31L241 41L170 116L151 126Z" fill="#ffba19"/>
  </g>
 </svg>
 <span>{{ c.category }}</span>
</div>
</template>
