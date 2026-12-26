<script setup lang="ts">
import en from "element-plus/es/locale/lang/en";
import simplified from "element-plus/es/locale/lang/zh-cn";
import traditional from "element-plus/es/locale/lang/zh-tw";
import { preferences } from "./presentation";
const locales = { en, "zh-CN": simplified, "zh-TW": traditional };
</script>

<template>
  <el-config-provider :locale="locales[preferences.state.language]">
  <RouterView />
  </el-config-provider>
</template>
