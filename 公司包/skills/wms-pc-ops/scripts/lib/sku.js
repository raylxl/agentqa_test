/**
 * SKU 档案查询：取箱规、温层、拆零标记、单位换算。
 *
 * 【重要】箱规是档案里的可变配置，不是常量。
 * 任何整箱/零数断言都必须先用本模块取实时值，并在结果里留下
 * 「箱规值 + 查询时间 + 来源」作为依据。档案改了就按新值算，不得改档案迎合用例。
 *
 * 箱规在页面上的两个来源（互为交叉验证）：
 *   1. 列表行文案：`1件=10袋`（人可读，做展示与交叉校验）
 *   2. 编辑页字段 `#level2_convertQuantity`（数值，做计算）
 */
const ui = require('./ui');

const SKU_PATH = '/#/tenant/base/sku';
const FIELD_LABELS = {
  level2: '二级换算一级数',
  level3: '三级换算一级数',
  level1: '一级换算一级数',
};

async function openSkuPage(page) {
  const cfg = require('./env').loadConfig();
  // SKU 档案在租户域，不是 ofc 域；直接 goto 稳定
  await page.goto(cfg.baseUrl + SKU_PATH, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4200);
  await page.waitForSelector('tbody tr', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1000);
}

/** 从文案解析箱规，如 `1件=10袋` → { qty: 10, baseQty: 1 } */
function parseBoxDesc(text) {
  const m = String(text || '').match(/(\d+)\s*([^\s=\d]+)\s*=\s*(\d+)\s*([^\s=\d]+)/);
  if (!m) return null;
  return { qty: Number(m[3]), unit: m[4], baseQty: Number(m[1]), baseUnit: m[2], desc: m[0].trim() };
}

async function querySku(page, sku) {
  await openSkuPage(page);
  const si = page.locator('#codeList').first();
  await si.waitFor({ state: 'visible', timeout: 20000 });
  await si.fill(String(sku));
  await page.waitForTimeout(350);
  await ui.clickQuery(page);

  const rows = await ui.rowTexts(page);
  const rec = {
    sku,
    rowCount: rows.length,
    rows: rows.map(r => r.text),
    boxRule: null,
    fields: {},
    unitDesc: '',
    queriedAt: new Date().toISOString(),
    source: '',
  };

  const hit = page.locator('tbody tr:visible').filter({ hasText: String(sku) }).first();
  if (!(await hit.count())) {
    rec.status = 'NOT_FOUND';
    return rec;
  }
  rec.rowText = ((await hit.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
  const parsed = parseBoxDesc(rec.rowText);
  if (parsed) { rec.boxRule = parsed.qty; rec.unitDesc = parsed.desc; }

  // 打开编辑页取精确换算值（只读查看，不保存）。
  // 编辑页首次渲染会分批挂载表单分组，字段可能还没出来，需重试读取。
  const edit = hit.locator('button:visible').filter({ hasText: /^编\s*辑$|^总部编辑$/ }).first();
  if (await edit.count()) {
    await edit.click();
    await page.waitForTimeout(3600);
    rec.detailUrl = page.url();

    const readForm = () => page.locator('.ant-form-item:visible').evaluateAll(els => els.map(e => {
      const lb = e.querySelector('label');
      const label = lb ? (lb.innerText || '').replace(/\s+/g, ' ').trim() : '';
      const inp = e.querySelector('input.ant-input, input.ant-input-number-input, textarea') || e.querySelector('input');
      const sel = e.querySelector('.ant-select-selection-item');
      return {
        label,
        id: inp ? (inp.id || '') : '',
        val: inp ? inp.value : '',
        sel: sel ? (sel.innerText || '').trim() : '',
      };
    }).filter(x => x.label));

    let byLabel = await readForm();
    const hasConvert = arr => arr.some(x => x.id === 'level2_convertQuantity' && x.val);
    for (let attempt = 0; attempt < 4 && !hasConvert(byLabel); attempt++) {
      await page.waitForTimeout(1200);
      // 表单可能在折叠分组里，尝试展开
      const expand = page.locator('.ant-collapse-header:visible, .anticon-down:visible').first();
      if (attempt === 1 && await expand.count()) await expand.click({ force: true }).catch(() => {});
      byLabel = await readForm();
    }

    rec.formFields = byLabel
      .map(x => ({ label: x.label, id: x.id, value: x.val || x.sel }))
      .filter(x => x.value);

    const pick = (label, nth) => {
      const list = byLabel.filter(x => x.label === label);
      const it = list[nth || 0];
      return it ? (it.val || it.sel) : '';
    };
    const pickById = id => {
      const it = byLabel.find(x => x.id === id);
      return it ? it.val : '';
    };

    rec.fields = {
      '所属货主': pick('所属货主'),
      'SKU编码': pick('SKU编码'),
      'SKU名称': pick('SKU名称') || pick('货品名称'),
      '温层': pick('温层'),
      '是否拆零': pick('是否拆零') || pick('拆零'),
      '一级单位': pick('单位名称', 0),
      '二级单位': pick('单位名称', 1),
      '三级单位': pick('单位名称', 2),
      '规格描述': pick('规格描述'),
    };
    const l2 = pickById('level2_convertQuantity') || pick('二级换算一级数');
    const l3 = pickById('level3_convertQuantity') || pick('三级换算一级数');
    rec.convert = { level2: l2, level3: l3 };

    // 箱规取值优先级：规格描述（最稳定）→ 列表行文案 → 换算字段
    const specDesc = rec.fields['规格描述'];
    const fromSpec = parseBoxDesc(specDesc);
    const fromRow = parseBoxDesc(rec.rowText);

    if (fromSpec) {
      rec.boxRule = fromSpec.qty;
      rec.unitDesc = fromSpec.desc;
      rec.source = '档案「规格描述」字段';
    } else if (fromRow) {
      rec.boxRule = fromRow.qty;
      rec.unitDesc = fromRow.desc;
      rec.source = 'SKU列表行文案';
    } else if (l2 && Number(l2) > 0) {
      rec.boxRule = Number(l2);
      rec.unitDesc = `1${rec.fields['二级单位'] || '件'}=${l2}${rec.fields['一级单位'] || ''}`;
      rec.source = '表单 #level2_convertQuantity';
    } else {
      rec.source = '未取到';
    }
    // 交叉校验：两个来源不一致要暴露出来，不要静默取其一
    if (fromSpec && l2 && Number(l2) > 0 && Number(l2) !== fromSpec.qty) {
      rec.boxRuleConflict = { 规格描述: fromSpec.qty, 换算字段: Number(l2) };
    }

    rec.qtyInputs = await page.locator('input:visible').evaluateAll(els =>
      els.filter(e => e.value && /^[0-9.]+$/.test(e.value) && e.id)
        .slice(0, 20).map(e => ({ id: e.id, val: e.value }))
    ).catch(() => []);

    await ui.shot(page, 'sku-' + sku);
    // 离开编辑页，不保存
    await openSkuPage(page);
  }

  rec.status = rec.boxRule ? 'OK' : 'NO_BOX_RULE';
  return rec;
}

/**
 * 箱规 → 整数/零数折算
 *   整数 = ⌊请求数量 ÷ 箱规⌋
 *   零数 = 请求数量 − 整数 × 箱规
 *   货品总数 = 请求数量
 */
function splitByBox(reqQty, boxSize) {
  const q = Number(reqQty), b = Number(boxSize);
  if (!b || b <= 0 || Number.isNaN(b)) return { error: '箱规无效: ' + boxSize };
  if (Number.isNaN(q)) return { error: '请求数量无效: ' + reqQty };
  const integer = Math.floor(q / b);
  const remainder = q - integer * b;
  return { reqQty: q, boxSize: b, integer, remainder, total: q };
}

module.exports = { querySku, splitByBox, parseBoxDesc, SKU_PATH, FIELD_LABELS };
