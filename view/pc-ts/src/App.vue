<template>
  <el-config-provider :locale="locales[preferences.state.language]">
  <router-view />
  <SmsChallengeDialog />
  </el-config-provider>
</template>

<script setup lang="ts">
import en from "element-plus/es/locale/lang/en";
import simplified from "element-plus/es/locale/lang/zh-cn";
import traditional from "element-plus/es/locale/lang/zh-tw";
import { preferences } from "./presentation";
const locales = { en, "zh-CN": simplified, "zh-TW": traditional };

import SmsChallengeDialog from "@/components/auth/SmsChallengeDialog.vue";
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial,
    "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  background: #f5f5f5;
  color: #333;
}

a {
  text-decoration: none;
  color: inherit;
}

img {
  max-width: 100%;
}

/* 通用容器 */
.container {
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 15px;
}

/* 商品卡片网格 */
.goods-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
}

@media (max-width: 768px) {
  .goods-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}
</style>
