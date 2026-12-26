// Localize presentation expressions before Vue (including DCloud's MP compiler).
// Never rewrite model values, event handlers, comparisons, API data or v-html.
import { createRequire } from "node:module";
import { resolve } from "node:path";
const han = /\p{Script=Han}/u;
const displayAttributes = new Set([
  'label', 'title', 'alt', 'aria-label', 'placeholder', 'description', 'empty-text',
  'loading-text', 'start-placeholder', 'end-placeholder', 'range-separator', 'active-text',
  'inactive-text', 'confirm-button-text', 'cancel-button-text', 'content-placeholder',
  'no-data-text', 'no-match-text', 'message', 'label-text', 'error', 'header', 'sub-title',
]);
const displayValue = /^(?:message|toast|issue|(?:[\w$]+\??\.)*(?:label|error|hint|notice|warning|_status\.(?:_title|_msg|status_name)|errorMessage|scanStatus|statusText|emptyText|errorText|currentTitle|[a-zA-Z]+(?:Label|Error|Hint|Warning|Notice|StatusText|ButtonText))(?:\.value)?(?:\([^()]*\))?)$/u;
// UI helpers that return a label, including status(row).label and payment names.
const formattedLabel = /^(?:[\w$]+\.)*[\w$]+\([^()]*\)\??\.label$|^(?:payType|paymentName|formatStatus|statusName|statusText|orderStatusText|statusTitle|formatOrderStatus|formatPayType)\([^()]*\)$/u;
// These tab and filter loops display fixed options. Product, customer and
// custom menu names must stay verbatim.
const optionName = /^(?:tab|t|filter)\.name$/u;
const isLabel = value => displayValue.test(value) || formattedLabel.test(value) || optionName.test(value);
const quote = value => JSON.stringify(value).replaceAll('&', '\\u0026').replaceAll('<', '\\u003c');
const attribute = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

function createPresentationPlugin(directory) {
  const load = createRequire(resolve(directory, 'package.json'));
  const { parse } = load('vue/compiler-sfc');
  const ts = load('typescript');
  const MagicString = load('magic-string');
  const root = resolve(directory, 'src').replaceAll('\\', '/') + '/';

  function expression(source, force = false) {
    if (!han.test(source)) {
      return force || isLabel(source) ? 'shopText(' + source + ')' : source;
    }
    const tree = ts.createSourceFile('binding.ts', '(' + source + ')', ts.ScriptTarget.Latest, true);
    if (tree.parseDiagnostics.length) return source;
    const result = new MagicString(tree.text);
    function visit(node) {
      if (ts.isParenthesizedExpression(node)) visit(node.expression);
      else if (ts.isConditionalExpression(node)) {
        visit(node.whenTrue);
        visit(node.whenFalse);
      } else if (ts.isBinaryExpression(node)) {
        if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(node.operatorToken.kind)) {
          visit(node.right);
        } else if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
          visit(node.left);
          visit(node.right);
        }
      } else if (ts.isTemplateExpression(node)) {
        const key = node.head.text + node.templateSpans.map((s, i) => '{' + i + '}' + s.literal.text).join('');
        const args = node.templateSpans.map(s => expression(s.expression.getText(tree)));
        if (han.test(key)) result.overwrite(node.getStart(tree), node.end, 'shopText(' + [quote(key), ...args].join(', ') + ')');
      } else if (ts.isStringLiteralLike(node) && han.test(node.text)) {
        result.overwrite(node.getStart(tree), node.end, 'shopText(' + quote(node.text) + ')');
      } else if (isLabel(node.getText(tree))) {
        result.overwrite(node.getStart(tree), node.end, 'shopText(' + node.getText(tree) + ')');
      }
    }
    visit(tree.statements[0].expression);
    return result.toString().slice(1, -1);
  }

  function transform(code, id) {
    if (!id.startsWith(root) || /(?:\.test|\.d)\.ts$|\/SeekLink\.vue$|\/presentation\.ts$/.test(id)) return;
    const standalone = id.endsWith('.ts');
    if (!standalone && !id.endsWith('.vue')) return;
    const { template, scriptSetup, script } = standalone ? {} : parse(code, { filename: id }).descriptor;
    if (!standalone && (!template?.ast || (!scriptSetup && script))) return;
    const result = new MagicString(code);
    function replace(node, value) {
      result.overwrite(node.loc.start.offset, node.loc.end.offset, value);
    }
    function visit(node) {
      if (node.type === 2 && han.test(node.content)) {
        const key = node.content.trim().replace(/\s+/g, ' ');
        replace(node, node.content.replace(/\S[\s\S]*\S|\S/u, () => '{{ shopText(' + quote(key) + ') }}'));
      }
      if (node.type === 5) {
        const value = expression(node.content.content);
        if (value !== node.content.content) replace(node.content, value);
      }
      for (const prop of node.props || []) {
        const name = prop.type === 6 ? prop.name : prop.name === "bind" && prop.arg?.isStatic && prop.arg.content;
        if (!displayAttributes.has(name) && !(node.tag === 'el-tooltip' && name === 'content')) continue;
        // Element Plus also uses label as the submitted value when value is absent.
        if (name === 'label' && /^el-(?:radio|checkbox)/.test(node.tag) &&
            !node.props.some(p => p.name === 'value' || p.arg?.content === 'value')) continue;
        if (prop.value && han.test(prop.value.content)) {
          replace(prop, ':' + name + '="shopText(' + attribute(quote(prop.value.content)) + ')"');
        } else if (prop.exp) {
          const value = expression(prop.exp.content);
          if (value !== prop.exp.content) replace(prop, ':' + name + '="' + attribute(value) + '"');
        }
      }
      node.children?.forEach(visit);
    }
    if (template) visit(template.ast);
    const scriptSource = standalone ? code : scriptSetup?.content;
    if (scriptSource && /ElMessage|uni\.(?:show|setNavigation)/.test(scriptSource)) {
      const tree = ts.createSourceFile('setup.ts', scriptSource, ts.ScriptTarget.Latest, true);
      const offset = standalone ? 0 : scriptSetup.loc.start.offset;
      function localize(node) {
        if (!node || ts.isObjectLiteralExpression(node) || ts.isSpreadElement(node)) return;
        const text = node.getText(tree);
        const value = expression(text, true);
        if (value !== text) result.overwrite(offset + node.getStart(tree), offset + node.end, value);
      }
      function inspect(node) {
        if (ts.isCallExpression(node)) {
          const method = node.expression.getText(tree);
          const [first, second] = node.arguments;
          const dialog = /^ElMessageBox\.(?:alert|confirm|prompt)$/.test(method);
          if (dialog || /^ElMessage(?:\.(?:success|error|info|warning))?$/.test(method)) {
            localize(first);
            if (dialog) localize(second);
          } else if (!/^uni\.(?:showToast|showLoading|showModal|setNavigationBarTitle)$/.test(method)) {
            return ts.forEachChild(node, inspect);
          }
          for (const options of node.arguments.filter(ts.isObjectLiteralExpression)) {
            for (const property of options.properties) {
              if (ts.isPropertyAssignment(property) && /^(?:title|content|message|confirmButtonText|cancelButtonText|confirmText|cancelText)$/.test(property.name.getText(tree))) {
                if (method !== 'uni.setNavigationBarTitle' || han.test(property.initializer.getText(tree)) || property.initializer.getText(tree) === 'title.value') {
                  localize(property.initializer);
                }
              }
            }
          }
          return;
        }
        ts.forEachChild(node, inspect);
      }
      inspect(tree);
    }
    if (!result.hasChanged()) return;
    const binding = 'import { translate as shopText } from "@/presentation";\n';
    if (standalone) result.prepend(binding);
    else if (scriptSetup) result.prependLeft(scriptSetup.loc.start.offset, binding);
    else result.append('\n<script setup lang="ts">' + binding + '</script>');
    return { code: result.toString(), map: result.generateMap({ hires: true, source: id }) };
  }
  return { name: 'cinashop:presentation', enforce: 'pre', transform };
}

export { createPresentationPlugin, shopColors };

// Map the legacy light palette to semantic CSS variables, retaining the original
// fallback. Skip media, gradients, brand colors, shadows and third-party styles.
function shopColors() {
  return {
    postcssPlugin: 'cinashop:colors',
    Once(root, { result }) {
      const from = result.opts.from?.replaceAll('\\', '/') || '';
      if (!from.includes('/src/') || from.includes('/node_modules/')) return;
      root.walkDecls(decl => {
        const prop = decl.prop;
        const background = /^background(?:-color)?$/.test(prop);
        const border = /^border(?:-(?:top|right|bottom|left))?(?:-color)?$/.test(prop);
        if ((!background && !border && prop !== 'color') || /url\(|gradient|var\(/.test(decl.value)) return;
        decl.value = decl.value.replace(/#(?:[\da-f]{6}|[\da-f]{3})\b|\bwhite\b|\bblack\b/gi, color => {
          let hex = color.toLowerCase().slice(1);
          if (color.toLowerCase() === 'white') hex = 'fff';
          if (color.toLowerCase() === 'black') hex = '000';
          if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
          const rgb = hex.match(/../g).map(part => parseInt(part, 16));
          const min = Math.min(...rgb), max = Math.max(...rgb);
          const token = name => 'var(--shop-' + name + ', ' + color + ')';
          if (border) return min >= 160 && max - min < 48 ? token('line') : color;
          if (background) {
            if (min >= 252) return token('surface');
            if (min >= 212 && max - min < 26) return token('soft');
            if (min >= 190 && max >= 238) return token('tint');
          } else {
            if (max < 192 && max - min < 76) return token(max < 90 ? 'ink' : 'muted');
            if (max < 154 && min < 80 && max - min < 88) return token('ink');
          }
          return color;
        });
      });
    },
  };
}
