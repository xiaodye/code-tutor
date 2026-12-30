/**
 * 免 API Key 精品交互课件 #2：Raft 选主与网络分区（脑裂）模拟器
 * 零外部 CDN 依赖，自动继承宿主明暗主题变量，支持节点击杀/恢复、网络分区与投票动画。
 */
export const RAFT_LAB_HTML = `<!DOCTYPE html>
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
  button.primary { background: var(--ct-accent); border-color: var(--ct-accent); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12); }
  button.primary:hover:not(:disabled) { background: var(--ct-accent-hover); border-color: var(--ct-accent-hover); }
  button.red { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-red); }
  button.red:hover:not(:disabled) { background: var(--ct-red-soft); border-color: var(--ct-red); }
  button.amber { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-amber); }
  button.amber:hover:not(:disabled) { background: var(--ct-amber-soft); border-color: var(--ct-amber); }
  button.teal { background: var(--ct-surface-2); border-color: var(--ct-border); color: var(--ct-text); }

  .slider-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--ct-text-2);
  }
  input[type='range'] { width: 84px; accent-color: var(--ct-accent); }

  .workspace {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1.5fr) minmax(240px, 0.85fr);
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

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    flex-shrink: 0;
  }
  .panel-title { font-size: 13px; font-weight: 500; color: var(--ct-text); }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    border-radius: 6px;
    font-size: 12px;
    font-family: ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    color: var(--ct-text-2);
  }
  .pill.warn { background: var(--ct-red-soft); border-color: rgba(229, 83, 83, 0.35); color: var(--ct-red); }
  .pill.ok { background: var(--ct-green-soft); border-color: rgba(76, 195, 138, 0.3); color: var(--ct-green); }

  .canvas-box {
    flex: 1;
    min-height: 180px;
    background: var(--ct-canvas-bg);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    position: relative;
    overflow: hidden;
  }
  svg { width: 100%; height: 100%; display: block; }

  .node-cards {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
    margin-top: 12px;
    flex-shrink: 0;
  }
  .node-card {
    height: auto;
    white-space: normal;
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 8px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    text-align: left;
    transition: border-color 140ms var(--ct-ease), background-color 140ms var(--ct-ease);
  }
  .node-card.leader { border-color: var(--ct-accent); background: var(--ct-accent-soft); }
  .node-card.candidate { border-color: var(--ct-amber); background: var(--ct-amber-soft); }
  .node-card.dead { opacity: 0.52; border-style: dashed; border-color: var(--ct-red); }
  .node-card-top { display: flex; justify-content: space-between; font-weight: 500; font-family: ui-monospace, monospace; }
  .node-role { font-size: 11px; color: var(--ct-text-2); margin-top: 2px; }
  .bar-bg { height: 4px; border-radius: 2px; background: var(--ct-border); margin-top: 6px; overflow: hidden; }
  .bar-fill { height: 100%; background: var(--ct-teal); transition: width 140ms linear; }

  .log-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 12px;
    color: var(--ct-text-2);
  }
  .log-entry {
    padding: 6px 8px;
    border-radius: 6px;
    background: var(--ct-surface-2);
    border-left: 2px solid var(--ct-accent);
  }
  .log-entry.election { border-left-color: var(--ct-amber); }
  .log-entry.partition { border-left-color: var(--ct-red); }
  .log-entry.leader { border-left-color: var(--ct-green); }

  .quorum-box {
    background: var(--ct-surface-2);
    border: 1px solid var(--ct-border);
    border-radius: 8px;
    padding: 8px 12px;
    margin-bottom: 12px;
    font-size: 12px;
    color: var(--ct-text-2);
    flex-shrink: 0;
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div class="group">
      <button id="btn-toggle-run" class="primary">暂停心跳</button>
      <button id="btn-kill-leader" class="red">击杀当前 Leader</button>
      <button id="btn-partition" class="amber">制造脑裂分区 (2 vs 3)</button>
      <button id="btn-elect" class="teal">触发候选选举</button>
      <button id="btn-reset">重置集群</button>
    </div>

    <div class="group">
      <label class="slider-wrap">
        心跳间隔
        <input id="heartbeat-slider" type="range" min="100" max="400" step="50" value="200" />
        <span id="heartbeat-val">200ms</span>
      </label>
      <label class="slider-wrap">
        选举超时
        <input id="timeout-slider" type="range" min="150" max="600" step="50" value="300" />
        <span id="timeout-val">300ms</span>
      </label>
      <button id="btn-stuck" class="amber">这里卡住了</button>
    </div>
  </div>

  <div class="workspace">
    <section class="panel">
      <div class="panel-header">
        <span class="panel-title">5 节点 Raft 集群拓扑</span>
        <div class="group">
          <span class="pill" id="term-pill">Term 1</span>
          <span class="pill ok" id="cluster-pill">集群健康 · 5/5 在线</span>
        </div>
      </div>

      <div class="canvas-box">
        <svg id="raft-svg" viewBox="0 0 540 270" aria-label="Raft 节点与投票消息动画图"></svg>
      </div>

      <div class="node-cards" id="node-cards"></div>
    </section>

    <aside class="panel">
      <div class="panel-header">
        <span class="panel-title">多数派约束（Quorum）</span>
      </div>
      <div class="quorum-box" id="quorum-box">
        多数派阈值：<strong>3 / 5</strong>。只有能联系到至少 3 个在线节点的候选人才能赢得选举并成为 Leader。
      </div>

      <div class="panel-header">
        <span class="panel-title">共识事件与 RPC 日志</span>
      </div>
      <div class="log-list" id="log-list"></div>
    </aside>
  </div>

  <script>
    (function () {
      var POSITIONS = [
        { id: 'S1', x: 115, y: 78, group: 'A' },
        { id: 'S2', x: 115, y: 195, group: 'A' },
        { id: 'S3', x: 315, y: 55, group: 'B' },
        { id: 'S4', x: 430, y: 136, group: 'B' },
        { id: 'S5', x: 315, y: 218, group: 'B' },
      ];

      var state = {
        running: true,
        partitioned: false,
        heartbeatMs: 200,
        electionTimeoutMs: 300,
        tickCount: 0,
        nodes: [],
        packets: [],
        logs: [],
      };

      var svgEl = document.getElementById('raft-svg');
      var cardsEl = document.getElementById('node-cards');
      var logListEl = document.getElementById('log-list');
      var termPill = document.getElementById('term-pill');
      var clusterPill = document.getElementById('cluster-pill');
      var quorumBox = document.getElementById('quorum-box');
      var btnToggleRun = document.getElementById('btn-toggle-run');
      var btnPartition = document.getElementById('btn-partition');
      var heartbeatSlider = document.getElementById('heartbeat-slider');
      var heartbeatVal = document.getElementById('heartbeat-val');
      var timeoutSlider = document.getElementById('timeout-slider');
      var timeoutVal = document.getElementById('timeout-val');

      function initCluster() {
        state.running = true;
        state.partitioned = false;
        state.tickCount = 0;
        state.packets = [];
        state.nodes = POSITIONS.map(function (p, idx) {
          return {
            id: p.id,
            x: p.x,
            y: p.y,
            group: p.group,
            role: idx === 0 ? 'Leader' : 'Follower',
            term: 1,
            alive: true,
            votedFor: idx === 0 ? 'S1' : null,
            votes: idx === 0 ? 5 : 0,
            timer: 0,
            timeout: state.electionTimeoutMs + idx * 45,
          };
        });
        state.logs = [
          { kind: 'leader', text: '[Term 1] S1 当选 Leader，持续向 S2~S5 发送 AppendEntries 心跳。' },
        ];
        btnToggleRun.textContent = '暂停心跳';
        btnPartition.textContent = '制造脑裂分区 (2 vs 3)';
        render();
        sync('raft_init');
      }

      function canReach(a, b) {
        if (!a.alive || !b.alive) return false;
        if (!state.partitioned) return true;
        return a.group === b.group;
      }

      function maxTerm() {
        return state.nodes.reduce(function (m, n) { return Math.max(m, n.term); }, 1);
      }

      function addLog(kind, text) {
        state.logs.unshift({ kind: kind, text: text });
        if (state.logs.length > 20) state.logs = state.logs.slice(0, 20);
      }

      function buildSnapshot() {
        var leaders = state.nodes.filter(function (n) { return n.alive && n.role === 'Leader'; });
        return {
          demo: 'raft',
          running: state.running,
          partitioned: state.partitioned,
          electionTimeoutMs: state.electionTimeoutMs,
          maxTerm: maxTerm(),
          aliveCount: state.nodes.filter(function (n) { return n.alive; }).length,
          leaders: leaders.map(function (n) { return n.id + '@T' + n.term; }),
        };
      }

      function sync(reason) {
        window.TutorBridge.syncState(buildSnapshot(), reason);
      }

      function spawnPacket(from, to, kind) {
        state.packets.push({
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          kind: kind, // 'hb' | 'vote'
          progress: 0,
        });
      }

      function startElection(candidate) {
        if (!candidate.alive) return;
        candidate.term += 1;
        candidate.role = 'Candidate';
        candidate.votedFor = candidate.id;
        candidate.votes = 1;
        candidate.timer = 0;
        addLog('election', '[Term ' + candidate.term + '] ' + candidate.id + ' 选举超时，发起 RequestVote。');

        state.nodes.forEach(function (peer) {
          if (peer.id === candidate.id) return;
          if (!canReach(candidate, peer)) return;
          spawnPacket(candidate, peer, 'vote');
          if (peer.term < candidate.term) {
            peer.term = candidate.term;
            peer.role = 'Follower';
            peer.votedFor = candidate.id;
            peer.timer = 0;
            candidate.votes += 1;
            spawnPacket(peer, candidate, 'vote');
          }
        });

        if (candidate.votes >= 3) {
          candidate.role = 'Leader';
          addLog(
            'leader',
            '[Term ' + candidate.term + '] ' + candidate.id + ' 获得 ' + candidate.votes + '/5 多数派选票，晋升 Leader！'
          );
          sync('leader_elected_' + candidate.id);
          window.TutorBridge.emitMilestone(
            'checkpoint',
            candidate.id + ' 在 Term ' + candidate.term + ' 集齐 ' + candidate.votes + '/5 选票当选新 Leader（分区状态：' + (state.partitioned ? '已分区' : '未分区') + '）。',
            buildSnapshot()
          );
        } else {
          addLog(
            'partition',
            '[Term ' + candidate.term + '] ' + candidate.id + ' 仅获得 ' + candidate.votes + '/5 票，未达多数派（3 票），选主失败！'
          );
          sync('election_failed_' + candidate.id);
        }
      }

      function stepSimulation() {
        state.packets = state.packets
          .map(function (p) { return Object.assign({}, p, { progress: p.progress + 0.34 }); })
          .filter(function (p) { return p.progress < 1; });

        if (!state.running) {
          render();
          return;
        }

        state.tickCount += 1;

        // 仅在心跳周期到达时广播 AppendEntries，且发现更高 Term 立即退位停止发送
        var heartbeatTicks = Math.max(1, Math.round(state.heartbeatMs / 100));
        var isHeartbeatTick = state.tickCount % heartbeatTicks === 0;
        if (isHeartbeatTick) {
          state.nodes.forEach(function (node) {
            if (!node.alive || node.role !== 'Leader') return;
            for (var pIdx = 0; pIdx < state.nodes.length; pIdx++) {
              var peer = state.nodes[pIdx];
              if (peer.id === node.id || !canReach(node, peer)) continue;
              spawnPacket(node, peer, 'hb');
              if (peer.term > node.term) {
                node.term = peer.term;
                node.role = 'Follower';
                node.votedFor = null;
                addLog('election', '[Term ' + node.term + '] 旧 Leader ' + node.id + ' 发现更高任期，自动降级为 Follower。');
                sync('stale_leader_stepdown');
                break;
              }
              peer.term = Math.max(peer.term, node.term);
              if (peer.role !== 'Leader') {
                peer.role = 'Follower';
                peer.timer = 0;
              }
            }
          });
        }

        // Followers / Candidates advance election timer
        state.nodes.forEach(function (node) {
          if (!node.alive || node.role === 'Leader') return;
          node.timer += 60;
          if (node.timer >= node.timeout) {
            startElection(node);
          }
        });

        render();
      }

      function render() {
        var term = maxTerm();
        var aliveCount = state.nodes.filter(function (n) { return n.alive; }).length;
        var leaders = state.nodes.filter(function (n) { return n.alive && n.role === 'Leader'; });

        termPill.textContent = 'Term ' + term;
        if (state.partitioned) {
          clusterPill.className = 'pill warn';
          clusterPill.textContent = '网络分区中 · [S1,S2] ✂ [S3,S4,S5]';
          quorumBox.innerHTML =
            '<strong>脑裂保护生效：</strong>左侧分区 [S1, S2] 最多只有 2 票（&lt; 3），无法选出合法新主；右侧多数派 [S3, S4, S5] 拥有 3 票，可正常选出更高 Term 的 Leader！';
        } else if (leaders.length === 0) {
          clusterPill.className = 'pill warn';
          clusterPill.textContent = '无 Leader · 等待超时选举 (' + aliveCount + '/5 在线)';
          quorumBox.innerHTML =
            '当前没有存活的 Leader。跟随者节点的心跳计时器正在累积，首个超时的在线节点将递增 Term 并向其他节点广播 RequestVote。';
        } else {
          clusterPill.className = 'pill ok';
          clusterPill.textContent = 'Leader: ' + leaders[0].id + ' · ' + aliveCount + '/5 在线';
          quorumBox.innerHTML =
            '多数派阈值：<strong>3 / 5</strong>。点击「击杀当前 Leader」或「制造脑裂分区」观察任期递增与投票收敛。';
        }

        // Render SVG topology + partition wall + flying RPC packets
        var svgParts = [];
        for (var i = 0; i < state.nodes.length; i++) {
          for (var j = i + 1; j < state.nodes.length; j++) {
            var a = state.nodes[i];
            var b = state.nodes[j];
            var blocked = state.partitioned && a.group !== b.group;
            svgParts.push(
              '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '" ' +
                'stroke="' + (blocked ? 'var(--ct-red)' : 'var(--ct-border-strong)') + '" ' +
                'stroke-opacity="' + (blocked ? '0.28' : '0.65') + '" ' +
                (blocked ? 'stroke-dasharray="4 5" ' : '') +
                'stroke-width="1.5" />'
            );
          }
        }

        if (state.partitioned) {
          svgParts.push(
            '<line x1="215" y1="14" x2="215" y2="256" stroke="var(--ct-red)" stroke-width="2.5" stroke-dasharray="7 6" />' +
            '<rect x="168" y="10" width="94" height="22" rx="11" fill="var(--ct-red-soft)" stroke="var(--ct-red)" />' +
            '<text x="215" y="25" text-anchor="middle" fill="var(--ct-red)" font-size="11" font-weight="600">网络分区 ✂</text>'
          );
        }

        state.packets.forEach(function (p) {
          var cx = p.fromX + (p.toX - p.fromX) * p.progress;
          var cy = p.fromY + (p.toY - p.fromY) * p.progress;
          var color = p.kind === 'vote' ? 'var(--ct-amber)' : 'var(--ct-teal)';
          svgParts.push('<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="' + color + '" />');
        });

        state.nodes.forEach(function (n) {
          var fill = !n.alive
            ? 'var(--ct-surface-2)'
            : n.role === 'Leader'
              ? 'var(--ct-accent-soft)'
              : n.role === 'Candidate'
                ? 'var(--ct-amber-soft)'
                : 'var(--ct-surface)';
          var stroke = !n.alive
            ? 'var(--ct-red)'
            : n.role === 'Leader'
              ? 'var(--ct-accent)'
              : n.role === 'Candidate'
                ? 'var(--ct-amber)'
                : 'var(--ct-border-strong)';
          svgParts.push(
            '<g data-node="' + n.id + '" style="cursor:pointer">' +
              '<circle cx="' + n.x + '" cy="' + n.y + '" r="28" fill="' + fill + '" stroke="' + stroke + '" stroke-width="2.2" ' +
              (!n.alive ? 'stroke-dasharray="4 3"' : '') + ' />' +
              '<text x="' + n.x + '" y="' + (n.y - 4) + '" text-anchor="middle" fill="var(--ct-text)" font-size="12.5" font-weight="700">' + n.id + '</text>' +
              '<text x="' + n.x + '" y="' + (n.y + 11) + '" text-anchor="middle" fill="var(--ct-text-2)" font-size="9.5">' +
                (n.alive ? n.role : 'DEAD') +
              '</text>' +
              '<text x="' + n.x + '" y="' + (n.y + 42) + '" text-anchor="middle" fill="var(--ct-text-3)" font-size="10" font-family="ui-monospace,monospace">T' + n.term + '</text>' +
            '</g>'
          );
        });

        svgEl.innerHTML = svgParts.join('');

        cardsEl.innerHTML = '';
        state.nodes.forEach(function (n) {
          var btn = document.createElement('button');
          btn.className =
            'node-card ' +
            (!n.alive ? 'dead' : n.role === 'Leader' ? 'leader' : n.role === 'Candidate' ? 'candidate' : '');
          btn.dataset.nodeCard = n.id;
          var pct = !n.alive || n.role === 'Leader' ? 0 : Math.min(100, Math.round((n.timer / n.timeout) * 100));
          btn.innerHTML =
            '<div class="node-card-top"><span>' + n.id + '</span><span>T' + n.term + '</span></div>' +
            '<div class="node-role">' + (n.alive ? n.role : '已宕机 (点击恢复)') + '</div>' +
            '<div class="bar-bg"><div class="bar-fill" style="width:' + pct + '%"></div></div>';
          btn.addEventListener('click', function () {
            toggleNodeAlive(n.id);
          });
          cardsEl.appendChild(btn);
        });

        logListEl.innerHTML = '';
        state.logs.slice(0, 12).forEach(function (entry) {
          var div = document.createElement('div');
          div.className = 'log-entry ' + entry.kind;
          div.textContent = entry.text;
          logListEl.appendChild(div);
        });
      }

      function toggleNodeAlive(nodeId) {
        var node = state.nodes.find(function (n) { return n.id === nodeId; });
        if (!node) return;
        node.alive = !node.alive;
        if (!node.alive) {
          node.role = 'Follower';
          node.timer = 0;
          addLog('partition', '节点 ' + node.id + ' 被手动击杀（离线）。');
        } else {
          node.role = 'Follower';
          node.timer = 0;
          addLog('leader', '节点 ' + node.id + ' 已重新恢复上线。');
        }
        render();
        sync((node.alive ? 'revive_' : 'kill_') + node.id);
      }

      svgEl.addEventListener('click', function (e) {
        var g = e.target.closest('[data-node]');
        if (!g) return;
        toggleNodeAlive(g.getAttribute('data-node'));
      });

      btnToggleRun.addEventListener('click', function () {
        state.running = !state.running;
        btnToggleRun.textContent = state.running ? '暂停心跳' : '恢复心跳';
        sync(state.running ? 'resume_heartbeat' : 'pause_heartbeat');
      });

      document.getElementById('btn-kill-leader').addEventListener('click', function () {
        var leader = state.nodes.find(function (n) { return n.alive && n.role === 'Leader'; });
        if (!leader) {
          addLog('election', '当前集群中暂无存活 Leader。');
          render();
          return;
        }
        toggleNodeAlive(leader.id);
      });

      btnPartition.addEventListener('click', function () {
        state.partitioned = !state.partitioned;
        btnPartition.textContent = state.partitioned ? '恢复网络分区' : '制造脑裂分区 (2 vs 3)';
        if (state.partitioned) {
          addLog('partition', '网络分区生效：[S1, S2] 与 [S3, S4, S5] 之间网络阻断！');
          // Speed up majority partition follower timeout so user quickly observes election
          var s3 = state.nodes.find(function (n) { return n.id === 'S3'; });
          if (s3 && s3.alive) s3.timer = Math.max(s3.timer, s3.timeout - 60);
        } else {
          addLog('leader', '网络分区已恢复：旧任期 Leader 收到更高 Term 心跳后将自动退位。');
        }
        render();
        sync(state.partitioned ? 'partition_enabled' : 'partition_healed');
      });

      document.getElementById('btn-elect').addEventListener('click', function () {
        var target =
          state.nodes.find(function (n) { return n.alive && n.group === 'B' && n.role !== 'Leader'; }) ||
          state.nodes.find(function (n) { return n.alive && n.role !== 'Leader'; });
        if (target) {
          startElection(target);
          render();
        }
      });

      document.getElementById('btn-reset').addEventListener('click', initCluster);

      heartbeatSlider.addEventListener('input', function () {
        state.heartbeatMs = Number(heartbeatSlider.value);
        heartbeatVal.textContent = state.heartbeatMs + 'ms';
        sync('heartbeat_change_' + state.heartbeatMs);
      });

      timeoutSlider.addEventListener('input', function () {
        state.electionTimeoutMs = Number(timeoutSlider.value);
        timeoutVal.textContent = state.electionTimeoutMs + 'ms';
        state.nodes.forEach(function (n, idx) {
          n.timeout = state.electionTimeoutMs + idx * 45;
        });
        sync('timeout_change_' + state.electionTimeoutMs);
      });

      document.getElementById('btn-stuck').addEventListener('click', function () {
        window.TutorBridge.emitMilestone(
          'stuck',
          '在 Raft Term ' + maxTerm() + '（分区=' + state.partitioned + '）处点击求助：不太理解脑裂时旧 Leader 为什么不能继续提交日志。',
          buildSnapshot()
        );
      });

      initCluster();
      setInterval(stepSimulation, 240);
    })();
  </script>
</body>
</html>`;
