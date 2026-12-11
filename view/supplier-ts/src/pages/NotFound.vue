<template>
  <main class="not-found">
    <h1>页面不存在</h1>
    <p>此链接不受支持，请核对地址或重新进入供应商后台。</p>
    <RouterLink to="/dashboard">返回供应商首页</RouterLink>
  </main>
</template>

<style scoped>
.not-found {
  max-width: 32rem;
  margin: 12vh auto 0;
  padding: 1.5rem;
  text-align: center;
}
.not-found a {
  color: #2563eb;
}
</style>
