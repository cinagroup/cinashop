<script setup lang="ts">
import en from "element-plus/es/locale/lang/en";
import simplified from "element-plus/es/locale/lang/zh-cn";
import traditional from "element-plus/es/locale/lang/zh-tw";
import { preferences } from "./presentation";
const locales = { en, "zh-CN": simplified, "zh-TW": traditional };
</script>

<template>
  <el-config-provider :locale="locales[preferences.state.language]">
  <router-view />
  </el-config-provider>
</template>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial,
    "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  background: #f0f2f5;
}

a {
  text-decoration: none;
}
</style>

<style src="./styles/php-assets.css"></style>
