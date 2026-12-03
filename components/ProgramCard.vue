<script setup>
defineProps({g:Object,skills:String,saved:Boolean})
defineEmits(['save'])
</script>
<template><article><small>{{g.school}}</small><h3>{{g.degree}}</h3><p>{{g.level}} · {{g.years}}</p><strong>Минимум по каждому ЕГЭ</strong><ul><li v-for="[name,score] in g.exams">{{name}} — {{score}}</li></ul><p>Компетенции выпускника: {{skills}}.</p><button @click="$emit('save')">{{saved?'Открыть мой план':'Добавить в план'}}</button></article></template>
