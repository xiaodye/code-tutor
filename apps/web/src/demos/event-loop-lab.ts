/**
 * 免 API Key 精品交互课件 #3：JS Event Loop 宏微任务调度台
 * 零外部 CDN 依赖，内置 3 组递进难度异步样例、调用栈/微任务/宏任务四栏可视化与输出顺序预测自测。
 */
export const EVENT_LOOP_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  body {
    padding: 16px;
    font-size: 13px;
    line-height: 1.5;
    display: flex;
    flex-direction: column;
    gap: 12px;
    height: 100vh;
    overflow: hidden;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    background: var(--ct-surface);
    border: 1px solid var(--ct-border);
    border-radius: 12px;
    flex-shrink: 0;
  }

  .group { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .seg {
    display: inline-flex;
    background: var(--ct-bg);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 2px;
    gap: 2px;
  }

  button {
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    color: var(--ct-text);
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    height: 32px;
    padding: 0 12px;
    cursor: pointer;
    transition: background-color 150ms var(--ct-ease), border-color 150ms var(--ct-ease), color 150ms var(--ct-ease);
    white-space: nowrap;
  }
  button:hover:not(:disabled) { background: var(--ct-surface-3); border-color: var(--ct-border-strong); }
  button:disabled { opacity: 0.45; cursor: not-allowed; }
  button.seg-btn { border: 1px solid transparent; background: transparent; color: var(--ct-text-2); height: 28px; padding: 0 10px; border-radius: 6px; }
  button.seg-btn.active { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-text); }
  button.primary { background: var(--ct-accent); border-color: var(--ct-accent); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12); }
  button.primary:hover:not(:disabled) { background: var(--ct-accent-hover); border-color: var(--ct-accent-hover); }
  button.amber { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-amber); }
  button.amber:hover:not(:disabled) { background: var(--ct-amber-soft); border-color: var(--ct-amber); }

  .workspace {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(356px, 1.06fr) minmax(0, 1.1fr);
    gap: 12px;
  }
  @media (max-width: 720px) {
    body { height: auto; overflow: auto; }
    .workspace { grid-template-columns: 1fr; }
  }

  .panel {
    background: var(--ct-surface);
    border: 1px solid var(--ct-border);
    border-radius: 12px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }
  .panel-title { font-size: 13px; font-weight: 500; color: var(--ct-text); margin-bottom: 8px; font-variant-numeric: tabular-nums; }

  .code-box {
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--ct-code-bg);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 12px 0;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.7;
  }
  .code-line {
    display: flex;
    gap: 12px;
    padding: 0 12px;
    white-space: pre;
    color: var(--ct-text-2);
  }
  .code-line.active {
    background: var(--ct-accent-soft);
    color: var(--ct-text);
    border-left: 2px solid var(--ct-accent);
  }
  .line-no { color: var(--ct-text-3); width: 20px; text-align: right; user-select: none; font-variant-numeric: tabular-nums; }

  .explain-box {
    margin-top: 12px;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid var(--ct-border);
    background: var(--ct-surface-2);
    font-size: 12px;
    color: var(--ct-text);
    flex-shrink: 0;
  }

  .queues-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    flex: 1;
    min-height: 0;
  }
  .queue-card {
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }
  .queue-head {
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--ct-text-2);
    margin-bottom: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    white-space: nowrap;
  }
  .queue-items {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: ui-monospace, monospace;
    font-size: 12px;
  }
  .q-item {
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ct-surface);
    border: 1px solid var(--ct-border);
    color: var(--ct-text);
  }
  .q-item.micro { border-color: var(--ct-teal); background: var(--ct-teal-soft); }
  .q-item.macro { border-color: var(--ct-amber); background: var(--ct-amber-soft); }
  .q-item.out { border-color: var(--ct-green); background: var(--ct-green-soft); }
  .q-empty { color: var(--ct-text-3); font-size: 12px; }

  .quiz-box {
    margin-top: 12px;
    padding: 12px;
    border-radius: 8px;
    border: 1px solid var(--ct-border);
    background: var(--ct-surface-2);
    flex-shrink: 0;
  }
  .quiz-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 8px; }
  .quiz-feedback { font-size: 12px; margin-top: 8px; min-height: 18px; }
  .quiz-feedback.ok { color: var(--ct-green); }
  .quiz-feedback.err { color: var(--ct-red); }
</style>
</head>
<body>
  <div class="toolbar">
    <div class="group">
      <div class="seg" role="group" aria-label="代码样例难度切换">
        <button class="seg-btn active" data-snippet="basic">样例 1 · 基础微/宏任务</button>
        <button class="seg-btn" data-snippet="nested">样例 2 · 嵌套微任务</button>
        <button class="seg-btn" data-snippet="async-await">样例 3 · async/await 切分</button>
      </div>
    </div>

    <div class="group">
      <button id="btn-prev">上一步</button>
      <button id="btn-next" class="primary">单步推演</button>
      <button id="btn-reset">重置</button>
      <button id="btn-stuck" class="amber">这里卡住了</button>
    </div>
  </div>

  <div class="workspace">
    <section class="panel">
      <div class="panel-title">异步代码片段（<span id="step-indicator">Step 0 / 0</span>）</div>
      <div class="code-box" id="code-box"></div>
      <div class="explain-box" id="explain-box"></div>
    </section>

    <section class="panel">
      <div class="panel-title">运行时队列实时状态</div>
      <div class="queues-grid">
        <div class="queue-card">
          <div class="queue-head"><span>Call Stack · 调用栈</span><span id="cnt-stack">0</span></div>
          <div class="queue-items" id="list-stack"></div>
        </div>
        <div class="queue-card">
          <div class="queue-head"><span>Microtask · 微任务</span><span id="cnt-micro">0</span></div>
          <div class="queue-items" id="list-micro"></div>
        </div>
        <div class="queue-card">
          <div class="queue-head"><span>Macrotask · 宏任务</span><span id="cnt-macro">0</span></div>
          <div class="queue-items" id="list-macro"></div>
        </div>
        <div class="queue-card">
          <div class="queue-head"><span>Console · 输出</span><span id="cnt-out">0</span></div>
          <div class="queue-items" id="list-out"></div>
        </div>
      </div>

      <div class="quiz-box">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <span style="font-size:12px; font-weight:500; color:var(--ct-text);">预测输出顺序自测</span>
          <span style="font-size:12px; font-family:ui-monospace, monospace; font-variant-numeric:tabular-nums; color:var(--ct-text-3);" id="wrong-count">错误次数：0</span>
        </div>
        <div class="quiz-row" id="quiz-choices"></div>
        <div class="quiz-feedback" id="quiz-feedback"></div>
      </div>
    </section>
  </div>

  <script>
    (function () {
      var SNIPPETS = {
        basic: {
          title: '基础微/宏任务优先级',
          code: [
            'console.log("1");',
            'setTimeout(() => console.log("2"), 0);',
            'Promise.resolve().then(() => console.log("3"));',
            'console.log("4");',
          ],
          options: ['1 → 4 → 3 → 2', '1 → 2 → 3 → 4', '1 → 3 → 4 → 2'],
          answer: '1 → 4 → 3 → 2',
          steps: [
            { line: 0, stack: ['<script>'], micro: [], macro: [], out: [], explain: '全局同步脚本压入 Call Stack，准备逐行执行。' },
            { line: 1, stack: ['<script>', 'log("1")'], micro: [], macro: [], out: ['1'], explain: '同步执行 console.log("1")，立即输出 1。' },
            { line: 2, stack: ['<script>', 'setTimeout(...)'], micro: [], macro: ['T1: log("2")'], out: ['1'], explain: '定时器回调被排入 Macrotask Queue（宏任务队列）。' },
            { line: 3, stack: ['<script>', 'Promise.then(...)'], micro: ['M1: log("3")'], macro: ['T1: log("2")'], out: ['1'], explain: '已决 Promise 的 .then 回调排入 Microtask Queue（微任务队列）。' },
            { line: 4, stack: ['<script>', 'log("4")'], micro: ['M1: log("3")'], macro: ['T1: log("2")'], out: ['1', '4'], explain: '同步代码全部执行完毕，即将退出全局脚本并触发微任务检查点。' },
            { line: 3, stack: ['M1: log("3")'], micro: [], macro: ['T1: log("2")'], out: ['1', '4', '3'], explain: '微任务检查点优先于下一个宏任务：清空 Microtask Queue，输出 3。' },
            { line: 2, stack: ['T1: log("2")'], micro: [], macro: [], out: ['1', '4', '3', '2'], explain: '下一轮 Tick 取出宏任务 T1 执行，输出 2。最终顺序：1 → 4 → 3 → 2。' },
          ],
        },
        nested: {
          title: '微任务嵌套微任务',
          code: [
            'setTimeout(() => console.log("A"), 0);',
            'Promise.resolve().then(() => {',
            '  console.log("B");',
            '  queueMicrotask(() => console.log("C"));',
            '});',
            'console.log("D");',
          ],
          options: ['D → B → C → A', 'D → B → A → C', 'B → C → D → A'],
          answer: 'D → B → C → A',
          steps: [
            { line: 0, stack: ['<script>'], micro: [], macro: [], out: [], explain: '同步脚本开始执行。' },
            { line: 1, stack: ['<script>', 'setTimeout(A)'], micro: [], macro: ['T1: log("A")'], out: [], explain: '宏任务 T1（输出 A）进入 Macrotask Queue。' },
            { line: 2, stack: ['<script>', 'Promise.then'], micro: ['M1: B + queue(C)'], macro: ['T1: log("A")'], out: [], explain: '微任务 M1 进入 Microtask Queue。' },
            { line: 6, stack: ['<script>', 'log("D")'], micro: ['M1: B + queue(C)'], macro: ['T1: log("A")'], out: ['D'], explain: '同步输出 D，主调用栈即将清空。' },
            { line: 3, stack: ['M1'], micro: ['M2: log("C")'], macro: ['T1: log("A")'], out: ['D', 'B'], explain: '执行微任务 M1 输出 B，同时把新的微任务 M2 追加到当前微任务队列！' },
            { line: 4, stack: ['M2: log("C")'], micro: [], macro: ['T1: log("A")'], out: ['D', 'B', 'C'], explain: '关键规则：微任务队列必须彻底清空（含新追加的 M2）后，才轮到宏任务！' },
            { line: 1, stack: ['T1: log("A")'], micro: [], macro: [], out: ['D', 'B', 'C', 'A'], explain: '微任务彻底清空后执行宏任务 T1，输出 A。最终：D → B → C → A。' },
          ],
        },
        'async-await': {
          title: 'async / await 与 Promise 构造器',
          code: [
            'async function run() {',
            '  console.log("S1");',
            '  await Promise.resolve();',
            '  console.log("M1");',
            '}',
            'run();',
            'new Promise((res) => { console.log("S2"); res(); }).then(() => console.log("M2"));',
          ],
          options: ['S1 → S2 → M1 → M2', 'S1 → M1 → S2 → M2', 'S2 → S1 → M2 → M1'],
          answer: 'S1 → S2 → M1 → M2',
          steps: [
            { line: 6, stack: ['<script>', 'run()'], micro: [], macro: [], out: [], explain: '调用 async 函数 run()，await 之前的代码完全同步执行。' },
            { line: 2, stack: ['<script>', 'run()', 'log("S1")'], micro: [], macro: [], out: ['S1'], explain: '同步输出 S1。' },
            { line: 3, stack: ['<script>', 'await'], micro: ['Resume run() -> M1'], macro: [], out: ['S1'], explain: '遇到 await：暂停 run()，把后续恢复执行注册为微任务并立即交还调用栈！' },
            { line: 7, stack: ['<script>', 'new Promise executor'], micro: ['Resume run() -> M1', 'then -> M2'], macro: [], out: ['S1', 'S2'], explain: 'Promise 构造器函数是同步执行的：输出 S2，随后 .then 注册第二个微任务 M2。' },
            { line: 4, stack: ['Resume run() -> M1'], micro: ['then -> M2'], macro: [], out: ['S1', 'S2', 'M1'], explain: '按 FIFO 顺序先恢复第一个微任务，输出 M1。' },
            { line: 7, stack: ['then -> M2'], micro: [], macro: [], out: ['S1', 'S2', 'M1', 'M2'], explain: '接着执行第二个微任务，输出 M2。最终顺序：S1 → S2 → M1 → M2。' },
          ],
        },
      };

      var state = {
        snippetKey: 'basic',
        stepIdx: 0,
        wrongGuesses: 0,
        solved: false,
      };

      var codeBox = document.getElementById('code-box');
      var explainBox = document.getElementById('explain-box');
      var stepIndicator = document.getElementById('step-indicator');
      var choicesEl = document.getElementById('quiz-choices');
      var feedbackEl = document.getElementById('quiz-feedback');
      var wrongCountEl = document.getElementById('wrong-count');

      function currentSnippet() {
        return SNIPPETS[state.snippetKey];
      }

      function buildSnapshot() {
        var sn = currentSnippet();
        var cur = sn.steps[state.stepIdx];
        return {
          demo: 'event-loop',
          snippet: state.snippetKey,
          step: state.stepIdx,
          totalSteps: sn.steps.length - 1,
          wrongGuesses: state.wrongGuesses,
          solved: state.solved,
          output: cur.out,
        };
      }

      function sync(reason) {
        window.TutorBridge.syncState(buildSnapshot(), reason);
      }

      function renderQueue(listId, countId, items, itemClass) {
        var el = document.getElementById(listId);
        document.getElementById(countId).textContent = String(items.length);
        el.innerHTML = '';
        if (items.length === 0) {
          var empty = document.createElement('div');
          empty.className = 'q-empty';
          empty.textContent = '空';
          el.appendChild(empty);
          return;
        }
        items.forEach(function (txt) {
          var div = document.createElement('div');
          div.className = 'q-item ' + (itemClass || '');
          div.textContent = txt;
          el.appendChild(div);
        });
      }

      function render() {
        var sn = currentSnippet();
        var cur = sn.steps[state.stepIdx];

        stepIndicator.textContent = 'Step ' + state.stepIdx + ' / ' + (sn.steps.length - 1);
        codeBox.innerHTML = '';
        sn.code.forEach(function (lineText, idx) {
          var row = document.createElement('div');
          row.className = 'code-line' + (cur.line === idx + 1 ? ' active' : '');
          row.innerHTML = '<span class="line-no">' + (idx + 1) + '</span><span></span>';
          row.lastChild.textContent = lineText;
          codeBox.appendChild(row);
        });

        explainBox.textContent = cur.explain;
        renderQueue('list-stack', 'cnt-stack', cur.stack, '');
        renderQueue('list-micro', 'cnt-micro', cur.micro, 'micro');
        renderQueue('list-macro', 'cnt-macro', cur.macro, 'macro');
        renderQueue('list-out', 'cnt-out', cur.out, 'out');

        document.getElementById('btn-prev').disabled = state.stepIdx === 0;
        document.getElementById('btn-next').disabled = state.stepIdx >= sn.steps.length - 1;
        wrongCountEl.textContent = '错误次数：' + state.wrongGuesses;

        choicesEl.innerHTML = '';
        sn.options.forEach(function (opt, idx) {
          var btn = document.createElement('button');
          btn.dataset.choiceIndex = String(idx);
          btn.dataset.choiceValue = opt;
          btn.textContent = opt;
          btn.addEventListener('click', function () {
            handleGuess(opt);
          });
          choicesEl.appendChild(btn);
        });
      }

      function handleGuess(option) {
        var sn = currentSnippet();
        if (option === sn.answer) {
          state.solved = true;
          feedbackEl.className = 'quiz-feedback ok';
          feedbackEl.textContent = '回答正确！输出顺序确为 ' + sn.answer + '。';
          sync('quiz_correct');
          window.TutorBridge.emitMilestone(
            'lab_complete',
            '在 Event Loop 样例「' + sn.title + '」中准确预测了异步输出顺序：' + sn.answer + '。',
            buildSnapshot()
          );
        } else {
          state.wrongGuesses += 1;
          wrongCountEl.textContent = '错误次数：' + state.wrongGuesses;
          feedbackEl.className = 'quiz-feedback err';
          feedbackEl.textContent =
            '还不完全对（你选了 ' + option + '）。提示：先看同步调用栈，再看微任务队列何时彻底清空！';
          sync('quiz_wrong_' + state.wrongGuesses);
          if (state.wrongGuesses >= 2) {
            window.TutorBridge.emitMilestone(
              'repeated_mistake',
              '在 Event Loop 样例「' + sn.title + '」输出预测中已连续答错 ' + state.wrongGuesses + ' 次（最新误选：' + option + '）。',
              buildSnapshot()
            );
          }
        }
      }

      document.querySelectorAll('[data-snippet]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.snippetKey = btn.dataset.snippet;
          state.stepIdx = 0;
          state.wrongGuesses = 0;
          state.solved = false;
          feedbackEl.textContent = '';
          document.querySelectorAll('[data-snippet]').forEach(function (b) {
            b.classList.toggle('active', b === btn);
          });
          render();
          sync('switch_snippet_' + state.snippetKey);
        });
      });

      document.getElementById('btn-prev').addEventListener('click', function () {
        if (state.stepIdx > 0) {
          state.stepIdx -= 1;
          render();
          sync('step_' + state.stepIdx);
        }
      });

      document.getElementById('btn-next').addEventListener('click', function () {
        var sn = currentSnippet();
        if (state.stepIdx < sn.steps.length - 1) {
          state.stepIdx += 1;
          render();
          sync('step_' + state.stepIdx);
        }
      });

      document.getElementById('btn-reset').addEventListener('click', function () {
        state.stepIdx = 0;
        state.wrongGuesses = 0;
        state.solved = false;
        feedbackEl.textContent = '';
        render();
        sync('eventloop_reset');
      });

      document.getElementById('btn-stuck').addEventListener('click', function () {
        window.TutorBridge.emitMilestone(
          'stuck',
          '在 Event Loop 样例「' + currentSnippet().title + '」第 ' + state.stepIdx + ' 步点击求助：分不清微任务与宏任务的执行时机。',
          buildSnapshot()
        );
      });

      render();
      sync('eventloop_init');
    })();
  </script>
</body>
</html>`;
