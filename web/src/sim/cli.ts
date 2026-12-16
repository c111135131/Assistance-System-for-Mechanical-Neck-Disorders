// npm run sim:budget：跑採購前模擬，結果寫到 docs/hardware/sim/（報告裡的數字都從這裡來）。
// 參數：--runs N（主要情境，預設 200）、--sweep-runs M（掃描與誤差來源，預設 100）。種子固定，重跑結果相同。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROM_DIRECTIONS } from '../screening/normative';
import { ATTRIBUTION, MAIN_CONFIGS, SWEEPS, SWEEP_BASE, applySweep, formatValue } from './budgetPlan';
import { GATES, runBudget, type BudgetSummary } from './runBudget';

const args = process.argv.slice(2);
const arg = (name: string, dflt: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const RUNS = arg('--runs', 200);
const SWEEP_RUNS = arg('--sweep-runs', 100);
const SEED = 'budget';
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/hardware/sim');

const DIR_LABEL: Record<string, string> = {
  flexion: '屈曲',
  extension: '伸展',
  lateralLeft: '左側彎',
  lateralRight: '右側彎',
  rotationLeft: '左旋轉',
  rotationRight: '右旋轉',
};

const f1 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : x.toFixed(1));
const f2 = (x: number | null | undefined) => (x === null || x === undefined || !Number.isFinite(x) ? '—' : x.toFixed(2));
const ok = (b: boolean | null) => (b === null ? '—' : b ? '通過' : '不通過');
const passAll = (s: BudgetSummary) => s.pass.rom !== false && s.pass.jpe !== false && s.pass.invalid;
const invalidPct = (s: BudgetSummary) => Math.max(s.rom?.invalidPct ?? 0, s.jpe?.invalidPct ?? 0);

function log(msg: string) {
  process.stdout.write(`${msg}\n`);
}

const t0 = Date.now();
const md: string[] = [];
const csv: string[] = [
  'group,label,value,runs,rom_worst_p95,' +
    ROM_DIRECTIONS.map((d) => `rom_${d}_p95,rom_${d}_bias`).join(',') +
    ',rom_invalid_pct,jpe_p95_vec,jpe_p95_ae,jpe_bias_ae,jpe_invalid_pct,jpe_side_mismatch_pct,mount_err_mean,mount_err_p95,mount_fail_pct,pass',
];

function csvRow(group: string, label: string, value: string, s: BudgetSummary): string {
  const dirs = ROM_DIRECTIONS.map((d) => `${f2(s.rom?.byDir[d]?.p95)},${f2(s.rom?.byDir[d]?.bias)}`).join(',');
  return [
    group,
    `"${label}"`,
    `"${value}"`,
    s.runs,
    f2(s.rom?.worstP95),
    dirs,
    f2(s.rom?.invalidPct),
    f2(s.jpe?.p95Vec),
    f2(s.jpe?.p95Ae),
    f2(s.jpe?.biasAe),
    f2(s.jpe?.invalidPct),
    f2(s.jpe?.sideMismatchPct),
    f2(s.mount.meanErr),
    f2(s.mount.p95Err),
    f2(s.mount.failPct),
    passAll(s) ? 'pass' : 'fail',
  ].join(',');
}

md.push('# 採購前模擬結果（自動產生）');
md.push('');
md.push(
  `由 \`web/\` 的 \`npm run sim:budget\` 產生，請勿手動修改。種子 \`${SEED}\`；主要情境各 ${RUNS} 次、參數掃描各 ${SWEEP_RUNS} 次（一半健康者、一半頸痛者，每次換一顆規格範圍內的感測器）。模型與假設見 [00-design-budget.md](../00-design-budget.md)。`,
);
md.push('');
md.push('## 決策門檻（模擬前定好）');
md.push('');
md.push('| 項目 | 門檻 |');
md.push('|---|---|');
md.push(`| 活動度（ROM）每個方向 95% 的誤差 | ≤ ${GATES.romP95Deg}° |`);
md.push(`| 單次閉眼歸位（JPE）95% 的誤差 | ≤ ${GATES.jpeP95Deg}°（切點 4.5° 的三分之一） |`);
md.push(`| 照規定做卻被判無效的比例 | ≤ ${GATES.invalidPct}% |`);
md.push('');

// ---------- 主要情境 ----------
md.push('## 主要情境');
md.push('');
md.push(
  '| 情境 | ROM 最差方向 P95 | ' +
    ROM_DIRECTIONS.map((d) => DIR_LABEL[d]).join(' | ') +
    ' | JPE P95 | 誤判無效 | 單側判定不一致 | 裝戴校正誤差（平均／P95） | 結果 |',
);
md.push('|---|---|' + ROM_DIRECTIONS.map(() => '---|').join('') + '---|---|---|---|---|');
const mainResults: BudgetSummary[] = [];
for (const { config, note } of MAIN_CONFIGS) {
  const s = runBudget(config, RUNS, SEED);
  mainResults.push(s);
  log(`${config.label}: ROM ${f2(s.rom?.worstP95)}° JPE ${f2(s.jpe?.p95Vec)}° 無效 ${f1(invalidPct(s))}% (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  csv.push(csvRow('main', config.label, note, s));
  md.push(
    `| ${config.label} | ${f1(s.rom?.worstP95)}° | ` +
      ROM_DIRECTIONS.map((d) => `${f1(s.rom?.byDir[d]?.p95)}°`).join(' | ') +
      ` | ${f2(s.jpe?.p95Vec)}° | ${f1(invalidPct(s))}% | ${f1(s.jpe?.sideMismatchPct)}% | ${f1(s.mount.meanErr)}°／${f1(s.mount.p95Err)}° | ${passAll(s) ? '通過' : '不通過'} |`,
  );
}
md.push('');
for (const { config, note } of MAIN_CONFIGS) md.push(`- **${config.label}**：${note}`);
md.push('- P95：95% 的量測誤差在這個數字以內（量到的值與同一時間的真實角度比較）。');
md.push('- 單側判定不一致：同一側 6 次的平均絕對誤差和 4.5° 切點比較，量到的與真實的判定不同的比例（主要發生在真實值剛好接近切點的人）。');
const truth = mainResults[0].jpe?.truthMeanAe;
if (truth) {
  md.push(
    `- 模擬族群的真實閉眼歸位平均誤差：健康者 ${f1(truth.healthy)}°、頸痛者 ${f1(truth.neckPain)}°（文獻約 2–2.5° 與 3–5°）。`,
  );
}
md.push('');

// ---------- 誤差從哪裡來 ----------
md.push(`## 誤差從哪裡來（從理想感測器開始，每次只加一種誤差，各 ${SWEEP_RUNS} 次）`);
md.push('');
md.push('| 加入的誤差 | ROM 最差方向 P95 | 最差的方向 | JPE P95 | 誤判無效 |');
md.push('|---|---|---|---|---|');
for (const cfg of ATTRIBUTION) {
  const s = runBudget(cfg, SWEEP_RUNS, `${SEED}-attrib`);
  const worst = Object.entries(s.rom?.byDir ?? {}).sort((a, b) => b[1]!.p95 - a[1]!.p95)[0];
  log(`  ${cfg.label}: ROM ${f2(s.rom?.worstP95)}° JPE ${f2(s.jpe?.p95Vec)}° (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  csv.push(csvRow('attribution', cfg.label, '', s));
  md.push(
    `| ${cfg.label} | ${f1(s.rom?.worstP95)}° | ${worst ? DIR_LABEL[worst[0]] : '—'} | ${f2(s.jpe?.p95Vec)}° | ${f1(invalidPct(s))}% |`,
  );
}
md.push('');

// ---------- 參數掃描 ----------
md.push(`## 參數掃描（以「${SWEEP_BASE.label}」為基準，一次只改一個參數）`);
md.push('');
const limits: string[] = [];
for (const sw of SWEEPS) {
  md.push(`### ${sw.title}`);
  md.push('');
  md.push(sw.note);
  md.push('');
  md.push('| 數值 | ROM 最差方向 P95 | JPE P95 | 誤判無效 | 結果 |');
  md.push('|---|---|---|---|---|');
  let limit: string | null = null;
  let broken = false;
  for (const v of sw.values) {
    const cfg = applySweep(SWEEP_BASE, sw, v);
    const s = runBudget(cfg, SWEEP_RUNS, `${SEED}-${String(sw.key)}`);
    const pass = passAll(s);
    log(`  ${cfg.label}: ROM ${f2(s.rom?.worstP95)}° JPE ${f2(s.jpe?.p95Vec)}° 無效 ${f1(invalidPct(s))}% ${pass ? 'ok' : 'FAIL'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    csv.push(csvRow(String(sw.key), sw.title, formatValue(sw, v), s));
    md.push(
      `| ${formatValue(sw, v)} | ${f1(s.rom?.worstP95)}° | ${f2(s.jpe?.p95Vec)}° | ${f1(invalidPct(s))}% | ${ok(pass)} |`,
    );
    if (sw.monotonic) {
      if (pass && !broken) limit = formatValue(sw, v);
      if (!pass) broken = true;
    }
  }
  if (sw.monotonic) {
    const text = limit ? `**仍合格的上限：${limit}**` : '**最小值就不合格**';
    md.push('');
    md.push(text);
    limits.push(`| ${sw.title} | ${limit ?? '—'} |`);
  }
  md.push('');
}

md.push('## 到貨驗收用的上限（由上面的掃描得到）');
md.push('');
md.push('| 項目 | 仍合格的上限 |');
md.push('|---|---|');
md.push(...limits);
md.push('');

mkdirSync(OUT, { recursive: true });
writeFileSync(resolve(OUT, 'summary.md'), md.join('\n'), 'utf8');
writeFileSync(resolve(OUT, 'results.csv'), csv.join('\n') + '\n', 'utf8');
log(`完成：${resolve(OUT, 'summary.md')}（${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
