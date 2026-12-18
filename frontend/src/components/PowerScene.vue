<script setup>
import {useId} from 'vue'
const id=useId()
</script>
<template>
<svg viewBox="0 0 800 336" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
  <defs>
    <linearGradient :id="id+'sky'" x2="95%" y2="42%">
      <stop stop-color="#003f98"/><stop offset=".55" stop-color="#1774d9"/><stop offset=".86" stop-color="#70c0f2"/><stop offset="1" stop-color="#d6eeff"/>
    </linearGradient>
    <linearGradient :id="id+'pv'" x2="0%" y2="100%"><stop stop-color="#3686cb"/><stop offset="1" stop-color="#002764"/></linearGradient>
    <linearGradient :id="id+'fade'"><stop stop-color="#003f98"/><stop offset="1" stop-color="#003f98" stop-opacity="0"/></linearGradient>
    <g :id="id+'mill'" fill="#fff">
      <path d="M-2 0L-5 160H5L2 0Z"/><path d="M0 0L2 0L5 160H0Z" fill="#b0d1ef"/>
      <g v-for="a in [0,120,240]" :key="a" :transform="'rotate('+a+')'">
        <path d="M0 0L-5-21Q-6-28 2-96L4-96L5-25Q5-16 0 0"/>
        <path d="M0 0L-5-21L1-75L1-12" fill="#beddf5"/>
      </g>
      <circle r="6"/><circle r="3" fill="#5a91c9"/>
    </g>
    <g :id="id+'panel'" stroke="#b4dcff">
      <rect width="100" height="54" :fill="'url(#'+id+'pv)'" stroke-width="1.4"/>
      <path v-for="n in 9" :key="n" :d="'M'+(10*n)+' 0v54'" stroke-width=".45"/>
      <path d="M0 9H100 M0 18H100 M0 27H100 M0 36H100 M0 45H100" stroke-width=".45"/>
      <path d="M0 0H100L0 33Z" fill="#fff" opacity=".08"/>
    </g>
  </defs>
  <rect width="800" height="336" :fill="'url(#'+id+'sky)'"/>
  <circle cx="606" cy="147" r="63" fill="#ffda41"/>
  <circle v-for="n in 4" :key="n" cx="606" cy="147" :r="65+n*18" fill="none" stroke="white" opacity=".17"/>
  <path d="M225 120H470L415 114L401 106H368L348 110H311Z M630 96H815L765 90L739 82H706L678 91Z M335 140H700L547 132L531 121H492L473 131Z" fill="#fff" opacity=".45"/>
  <path d="M0 195L309 160L354 176L418 145L471 180L532 150L566 173L608 158L659 181L720 139L746 145L800 105V337H0Z" fill="#76b2d8"/>
  <path d="M0 221L350 191L425 170L468 194L560 169L640 199L800 153V336H0Z" fill="#468cca"/>
  <use :href="'#'+id+'mill'" transform="translate(691 132) scale(.49)"/>
  <use :href="'#'+id+'mill'" transform="translate(431 157) scale(.41)"/>
  <path d="M220 238Q387 189 559 203T820 182V336H200Z" fill="#10579b"/>
  <g transform="translate(527 94) scale(.87)">
    <use :href="'#'+id+'mill'"/>
  </g>
  <path d="M0 238C446 263 605 185 800 211V336H0Z" fill="#76b96e"/>
  <path d="M0 223Q425 292 800 211V336H0Z" fill="#247897"/>
  <path d="M0 295Q300 186 800 268V336H0Z" fill="#0b427e"/>
  <path d="M700 336Q717 310 549 286Q427 269 555 240L565 241Q464 268 560 277Q740 295 767 336" fill="#fff2bc"/>
  <g v-for="r in 3" :key="r">
    <g :transform="'translate('+(213-r*45)+' '+(177+r*43)+') skewX(-30) scale('+(0.5+r*.17)+' '+(0.25+r*.14)+')'">
      <use v-for="n in 4" :key="n" :href="'#'+id+'panel'" :x="n*104"/>
    </g>
    <g :transform="'translate('+(435+r*42)+' '+(193+r*36)+') skewX(26) scale('+(0.48+r*.21)+' '+(0.24+r*.14)+')'">
      <use v-for="n in 5" :key="n" :href="'#'+id+'panel'" :x="n*104"/>
    </g>
  </g>
  <rect width="470" height="336" :fill="'url(#'+id+'fade)'"/>
</svg>
</template>
