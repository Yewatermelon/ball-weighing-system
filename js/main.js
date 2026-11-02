/**
 * main.js —— 应用入口
 * 负责人：开发B（交互工程师）或集成者
 * 职责：在 DOM 就绪后启动 UI 模块
 */
document.addEventListener('DOMContentLoaded', function () {
  if (typeof UI !== 'undefined' && UI.init) {
    UI.init();
  } else {
    console.error('UI 模块未加载，请检查 js/ui.js 是否引入');
  }
});
