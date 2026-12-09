import type { FieldOption } from "../domain/field";
import { isPlaceholderOption } from "../domain/render";

/**
 * ARIA で作られた部品を、人と同じ手順で操作する。
 *
 * 部品ライブラリの select（MUI、Vuetify、Radix、Headless UI、Element Plus、Ant Design）は
 * div や button で描かれていて、値を入れる口が無い。押して開き、出てきた選択肢を押す。
 * 選択肢は開くまで DOM に無いので、何を選ぶかは開いてから決める。
 *
 * 見分けるのは ARIA の role と属性（`aria-expanded` `aria-controls` `role=listbox`
 * `role=option`）で、ライブラリごとのクラス名には頼らない。例外は Ant Design だけ（{@link rowsOf}）。
 */

/** 待ち方。テストからは即座に解決するものを渡す。 */
export type Wait = (ms: number) => Promise<void>;

/** 様子を見る間隔（ミリ秒）。 */
const TICK_MS = 20;

/** 開くのを待つ回数。1 秒。 */
const OPEN_TICKS = 50;

/** 選んだあと閉じるのを待つ回数。0.3 秒。 */
const CLOSE_TICKS = 15;

/** 押したのが効いたかを見るまでの回数。0.1 秒。効いていなければもう一度押す。 */
const RETRY_TICKS = 5;

/** 端へ飛んだあと、仮想リストが行を描き足すかを見るまでの回数。 */
const SETTLE_TICKS = 3;

/** 仮想リストを送ったあと、行が描き直されるのを待つ回数の上限。0.2 秒。 */
const REDRAW_TICKS = 10;

/** 仮想リストを上から読むときの、スクロールの上限回数。 */
const SCAN_MAX = 200;

/** 開いた直後、選択肢が落ち着くのを待つ回数の上限。0.3 秒。 */
const STILL_TICKS = 15;

/** 落ち着いたと見なすまでに、続けて同じ様子だった回数。 */
const STILL_RUN = 2;

const LISTBOX = '[role="listbox"]';

/**
 * 指定した時間だけ待つ。
 *
 * @param ms 待つ時間（ミリ秒）
 * @returns 時間が経つと解決する Promise
 */
export const sleep: Wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 要素を押す。マウスで押して離すまでのイベントを順に投げる。
 *
 * `click` だけでは足りない。MUI の Select は `mousedown` で、Radix は `pointerdown` で開く。
 * 選択肢も、Radix は `pointerup` で選ぶ。全部投げておけば、どれを聞いている部品にも通じる。
 *
 * @param el 押す要素
 */
export function press(el: Element): void {
  const view = el.ownerDocument.defaultView;
  if (!view) {
    return;
  }
  const r = el.getBoundingClientRect();
  const base = {
    bubbles: true,
    cancelable: true,
    composed: true,
    button: 0,
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
  };
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    const init = { ...base, buttons: type.endsWith("down") ? 1 : 0, detail: 1 };
    const pointer = type.startsWith("pointer") && typeof view.PointerEvent === "function";
    el.dispatchEvent(
      pointer
        ? new view.PointerEvent(type, {
            ...init,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
          })
        : new view.MouseEvent(type, init),
    );
  }
}

/**
 * 部品の select を開いて、選択肢を 1 つ選ぶ。
 *
 * 1. 引き金を押して開く
 * 2. 選択肢を全部読む（仮想リストならスクロールして集める）
 * 3. `choose` に選択肢と、今選ばれている value を渡して、選ぶ value を決めてもらう
 * 4. 既に選ばれていれば、閉じて終わる（`overwrite` なら続ける。同じものを選ぶなら押さない）
 * 5. その選択肢を押す。効かなければもう一度だけ押す
 *
 * 既に選ばれていて選び直さないときも `choose` は呼ぶ。閉じているあいだは何が選ばれて
 * いるか読めない部品があり（Ant Design、Element Plus）、呼ぶ側はここで初めてそれを知る。
 *
 * どこで止まっても、開いたものは閉じて帰る。
 *
 * @param trigger 引き金（`collect` が集めた部品の `el`）
 * @param choose 選択肢と今の value（無ければ `null`）から、選ぶ value を決める。選ばないなら `null`
 * @param overwrite 既に選ばれていても選び直すか
 * @param wait 待ち方の差し替え
 * @returns 選べたら `true`
 */
export async function pickOption(
  trigger: HTMLElement,
  choose: (options: FieldOption[], current: string | null) => string | null,
  overwrite = false,
  wait: Wait = sleep,
): Promise<boolean> {
  const popup = await open(trigger, wait);
  if (!popup) {
    await close(trigger, null, wait);
    return false;
  }
  const listing = await list(popup, wait);
  const taken = listing.selected !== null && !isPlaceholderOption(listing.selected);
  const current = taken ? (listing.selected?.value ?? null) : null;
  const chosen = choose(listing.options, current);
  const value = !overwrite && taken ? null : chosen;
  if (value !== null && value === current) {
    // 選びたいものが既に選ばれている。押さない。選ばれた行をもう一度押すと外れる部品がある。
    await close(trigger, popup, wait);
    return true;
  }
  const row = value === null ? null : await reveal(popup, listing, value, wait);
  if (!row) {
    await close(trigger, popup, wait);
    return false;
  }

  const done = (): boolean => isClosed(trigger, popup) || isSelected(row);
  press(row);
  if (!(await until(done, RETRY_TICKS, wait))) {
    // 効いていない。Radix は、開いた直後の最初の pointerup を誤操作として捨てる。
    // 選ばれていないことを確かめてから、もう一度だけ押す。選ばれた行を二度押すと外れる部品がある。
    const again = (value === null ? null : find(popup, value)) ?? row;
    if (again.isConnected && !isSelected(again)) {
      press(again);
    }
  }
  const ok = await until(done, CLOSE_TICKS, wait);
  await close(trigger, popup, wait);
  return ok;
}

/**
 * 引き金を押して、選択肢の入った要素が出るのを待つ。
 *
 * @param trigger 引き金
 * @param wait 待ち方
 * @returns 選択肢を含む要素。出なければ `null`
 */
async function open(trigger: HTMLElement, wait: Wait): Promise<Element | null> {
  const before = new Set(trigger.ownerDocument.querySelectorAll(LISTBOX));
  if (trigger.getAttribute("aria-expanded") !== "true") {
    press(trigger);
  }
  let popup: Element | null = null;
  await until(
    () => {
      popup = popupOf(trigger, before);
      return popup !== null;
    },
    OPEN_TICKS,
    wait,
  );
  return popup;
}

/**
 * 開いた選択肢の入れ物を探す。
 *
 * 引き金の `aria-controls` / `aria-owns` が指す要素を先に見る。Element Plus は閉じている間も
 * listbox を DOM に置いたままにするので、「新しく現れた listbox」では見つからない。
 * 指していなければ、押す前には無かった listbox を探す。
 *
 * @param trigger 引き金
 * @param before 押す前からあった listbox
 * @returns 選択肢を含む要素。まだ開いていなければ `null`
 */
function popupOf(trigger: HTMLElement, before: ReadonlySet<Element>): Element | null {
  if (trigger.getAttribute("aria-expanded") === "false") {
    return null;
  }
  const doc = trigger.ownerDocument;
  for (const attr of ["aria-controls", "aria-owns"]) {
    const id = trigger.getAttribute(attr);
    const el = id ? doc.getElementById(id) : null;
    if (el && rowsOf(el).length > 0) {
      return el;
    }
  }
  for (const l of doc.querySelectorAll(LISTBOX)) {
    if (!before.has(l) && rowsOf(l).length > 0) {
      return l;
    }
  }
  return null;
}

/**
 * 選択肢の行。押せる要素。
 *
 * 普通は `role=option`。Ant Design だけは違う。listbox には読み上げ用の写しを 2 行だけ置き
 * （文字は value、表示名は `aria-label`）、押せる行は role の無い div として別に並べる。
 * 写しを読むと選択肢が 2 つしか無いことになるので、ここだけクラス名で引く。
 *
 * @param popup 選択肢の入れ物
 * @returns 行。DOM 順
 */
function rowsOf(popup: Element): HTMLElement[] {
  const antd = popup.closest(".ant-select-dropdown");
  const rows = antd
    ? antd.querySelectorAll<HTMLElement>(".ant-select-item-option")
    : popup.querySelectorAll<HTMLElement>('[role="option"]');
  return [...rows].filter(
    (r) => r.getAttribute("aria-disabled") !== "true" && !r.hasAttribute("data-disabled"),
  );
}

/**
 * 行を FieldOption にする。value は `data-value`（MUI、Google フォーム）、無ければ表示の文字。
 *
 * @param row 行
 * @returns value と表示テキスト
 */
function optionOf(row: HTMLElement): FieldOption {
  const text =
    (row.textContent ?? "").replace(/\s+/g, " ").trim() || (row.getAttribute("aria-label") ?? "");
  return { value: row.getAttribute("data-value") ?? text, text };
}

/**
 * 行が選ばれているか。
 *
 * `aria-selected` が普通。Radix は `aria-selected` をフォーカスの印にも使うので
 * `data-state` を見る。Ant Design はクラスで示す。
 *
 * @param row 行
 * @returns 選ばれていれば `true`
 */
function isSelected(row: Element): boolean {
  const state = row.getAttribute("data-state");
  if (state !== null) {
    return state === "checked";
  }
  return (
    row.getAttribute("aria-selected") === "true" ||
    row.classList.contains("ant-select-item-option-selected")
  );
}

/** 読み取った選択肢。 */
type Listing = {
  /** 全部の選択肢。並び順どおり */
  options: FieldOption[];
  /** 選ばれている選択肢 */
  selected: FieldOption | null;
  /** 選択肢をスクロールさせている要素 */
  scroller: HTMLElement | null;
};

/**
 * 今描かれている行の様子。描き直されたかどうかを比べるのに使う。
 *
 * @param popup 選択肢の入れ物
 * @returns 行の数と、先頭と末尾の文字
 */
function shapeOf(popup: Element): string {
  const rows = rowsOf(popup);
  const texts = [rows[0], rows[rows.length - 1]].map((r) => r?.textContent ?? "");
  return [rows.length, ...texts].join("\u0000");
}

/**
 * 開いた直後の選択肢が落ち着くのを待つ。
 *
 * 部品は開いたあとで、選ばれている行が見える位置までスクロールし、仮想リストなら行を
 * 描き直す（Vuetify は次の描画フレームで送る）。その前に読み始めると、こちらが送った位置を
 * 部品に戻されて、見えている行だけを全部だと思ってしまう。行の並びとスクロール位置が
 * 続けて同じになるまで待つ。
 *
 * @param popup 選択肢の入れ物
 * @param wait 待ち方
 */
async function settle(popup: Element, wait: Wait): Promise<void> {
  const shape = (): string => {
    const first = rowsOf(popup)[0];
    const scroller = first ? scrollerOf(first) : null;
    return `${shapeOf(popup)}\u0000${scroller?.scrollTop ?? ""}`;
  };
  let last = shape();
  for (let i = 0, run = 0; i < STILL_TICKS && run < STILL_RUN; i++) {
    await wait(TICK_MS);
    const now = shape();
    run = now === last ? run + 1 : 0;
    last = now;
  }
}

/**
 * 開いた選択肢を全部読む。
 *
 * 長いリストは、見えている行の近くしか描かないことがある（仮想リスト。Vuetify も Ant Design も
 * 10 行前後）。その先に生年の 2001 があっても DOM に無い。
 *
 * 端まで飛んでみて、行が増えなければ全部描かれている。増えたら仮想リストなので、
 * 上から 1 画面ずつ送って集め直す。`aria-setsize` が総数を教えてくれるなら、揃った所でやめ、
 * 揃わなければもう一度だけ読む。
 *
 * @param popup 選択肢の入れ物
 * @param wait 待ち方
 * @returns 選択肢と、選ばれているもの
 */
async function list(popup: Element, wait: Wait): Promise<Listing> {
  await settle(popup, wait);
  const first = rowsOf(popup)[0];
  const out: Listing = {
    options: [],
    selected: null,
    scroller: first ? scrollerOf(first) : null,
  };
  const scroller = out.scroller;
  const seen = new Set<string>();
  const read = (): number => {
    let added = 0;
    for (const row of rowsOf(popup)) {
      const o = optionOf(row);
      if (isSelected(row)) {
        out.selected = o;
      }
      if (!seen.has(o.value)) {
        seen.add(o.value);
        out.options.push(o);
        added += 1;
      }
    }
    return added;
  };
  const total = Number(first?.getAttribute("aria-setsize") ?? Number.NaN);
  const complete = (): boolean => Number.isFinite(total) && out.options.length >= total;
  /** 総数が分かっていて、まだ足りない。 */
  const short = (): boolean => Number.isFinite(total) && out.options.length < total;

  read();
  if (!scroller || complete()) {
    return out;
  }
  // 両端へ飛んでみる。選ばれた行が見える位置で開くので、開いた時点で端にいることがある。
  const home = scroller.scrollTop;
  let added = 0;
  for (const end of home > 0 ? [0, scroller.scrollHeight] : [scroller.scrollHeight]) {
    scroller.scrollTop = end;
    await wait(TICK_MS * SETTLE_TICKS);
    added += read();
  }
  // 先頭から開いて、下で増えた行で総数が揃ったなら、上で読んだ行の続きなので並び順も正しい。
  const inOrder = home === 0 && complete();
  // 総数に足りないなら、飛んだ先で行が増えていなくても読めていない行がある。
  const virtual = added > 0 || short();
  // 仮想リストで、間が抜けているか、途中から読んでいる。上から読み直す。
  // 描き直しが二度に分かれて来る部品では取りこぼすことがあるので、足りなければもう一度だけ読む。
  for (let pass = 0; virtual && !inOrder && pass < 2 && (pass === 0 || short()); pass++) {
    out.options = [];
    seen.clear();
    for (let i = 0, top = 0; i < SCAN_MAX; i++, top += scroller.clientHeight) {
      await scrollTo(popup, scroller, top, wait);
      read();
      if (top + scroller.clientHeight >= scroller.scrollHeight) {
        break;
      }
    }
  }
  scroller.scrollTop = home;
  return out;
}

/**
 * 仮想リストを送って、行が描き直されるのを待つ。
 *
 * 描き直しは scroll イベントのあとで、何ミリ秒かかるかは部品とマシンによる。描かれている行が
 * 変わるまで待つ。先頭の行だけを見てはいけない。Vuetify は下へ送ると末尾に行を足すだけで、
 * 先頭はしばらく残す。位置が変わらないとき（最初の 1 回）は待たない。
 *
 * @param popup 選択肢の入れ物
 * @param scroller スクロールさせる要素
 * @param top 送る位置
 * @param wait 待ち方
 */
async function scrollTo(
  popup: Element,
  scroller: HTMLElement,
  top: number,
  wait: Wait,
): Promise<void> {
  const before = shapeOf(popup);
  const from = scroller.scrollTop;
  scroller.scrollTop = top;
  if (scroller.scrollTop !== from) {
    await until(() => shapeOf(popup) !== before, REDRAW_TICKS, wait);
  }
}

/**
 * 行をスクロールさせている要素。
 *
 * @param row 行
 * @returns 中身がはみ出していて、はみ出しを切っている祖先。無ければ `null`
 */
function scrollerOf(row: Element): HTMLElement | null {
  const body = row.ownerDocument.body;
  for (let p = row.parentElement; p && p !== body; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && getComputedStyle(p).overflowY !== "visible") {
      return p;
    }
  }
  return null;
}

/**
 * その value の行。仮想リストで描かれていなければ、その行が出る位置まで送って出す。
 *
 * 位置は並び順から計算する。読んだときの位置を覚えておいて戻る方法は使えない。Vuetify は
 * 開いた瞬間だけ行を多めに描くので、同じ位置へ戻ってもその行が出るとは限らない。
 * 行の高さが揃っていないリストでは計算が外れるので、そのときは上から 1 画面ずつ送って探す。
 *
 * @param popup 選択肢の入れ物
 * @param listing 読み取った選択肢
 * @param value 選ぶ value
 * @param wait 待ち方
 * @returns 行。選択肢に無ければ `null`
 */
async function reveal(
  popup: Element,
  listing: Listing,
  value: string,
  wait: Wait,
): Promise<HTMLElement | null> {
  const index = listing.options.findIndex((o) => o.value === value);
  if (index < 0) {
    return null;
  }
  const scroller = listing.scroller;
  const row = find(popup, value);
  if (row || !scroller) {
    return row;
  }
  const appear = async (top: number): Promise<HTMLElement | null> => {
    scroller.scrollTop = top;
    await until(() => find(popup, value) !== null, REDRAW_TICKS, wait);
    return find(popup, value);
  };
  // その行が窓の中ほどに来る位置。
  const middle = ((index + 0.5) / listing.options.length) * scroller.scrollHeight;
  const guessed = await appear(Math.max(0, middle - scroller.clientHeight / 2));
  if (guessed) {
    return guessed;
  }
  for (let i = 0, top = 0; i < SCAN_MAX; i++, top += scroller.clientHeight) {
    const hit = await appear(top);
    if (hit || top + scroller.clientHeight >= scroller.scrollHeight) {
      return hit;
    }
  }
  return null;
}

/**
 * 今 DOM にある行から、その value のものを探す。
 *
 * @param popup 選択肢の入れ物
 * @param value 探す value
 * @returns 行。描かれていなければ `null`
 */
function find(popup: Element, value: string): HTMLElement | null {
  return rowsOf(popup).find((r) => optionOf(r).value === value) ?? null;
}

/**
 * 閉じているか。
 *
 * `aria-expanded` を見る。選択肢の要素が消えたかどうかでは分からない。Vuetify と
 * Element Plus は、閉じたあとも選択肢を DOM に残す。
 *
 * @param trigger 引き金
 * @param popup 選択肢の入れ物。開かなかったなら `null`
 * @returns 閉じていれば `true`
 */
function isClosed(trigger: HTMLElement, popup: Element | null): boolean {
  const expanded = trigger.getAttribute("aria-expanded");
  if (expanded !== null) {
    return expanded !== "true";
  }
  return popup === null || !popup.isConnected || rowsOf(popup).length === 0;
}

/**
 * 開いたままなら閉じる。Escape を送り、それでも閉じなければ引き金をもう一度押す。
 *
 * ここでだけ `keydown` を投げる。相手は開いた選択肢で、テキスト欄ではないので、
 * ふりがなの自動入力を誤作動させることは無い。
 *
 * @param trigger 引き金
 * @param popup 選択肢の入れ物。開かなかったなら `null`
 * @param wait 待ち方
 */
async function close(trigger: HTMLElement, popup: Element | null, wait: Wait): Promise<void> {
  const closed = (): boolean => isClosed(trigger, popup);
  if (closed()) {
    return;
  }
  const doc = trigger.ownerDocument;
  const view = doc.defaultView;
  const focused = doc.activeElement;
  const target = focused && focused !== doc.body ? focused : trigger;
  if (view) {
    const init = { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true };
    target.dispatchEvent(new view.KeyboardEvent("keydown", init));
    target.dispatchEvent(new view.KeyboardEvent("keyup", init));
  }
  if (await until(closed, CLOSE_TICKS, wait)) {
    return;
  }
  press(trigger);
  await until(closed, CLOSE_TICKS, wait);
}

/**
 * 条件が成り立つまで待つ。
 *
 * 時計ではなく回数で数える。テストは待ち時間を 0 にして回すので、時計では止まらない。
 *
 * @param cond 条件
 * @param ticks 見る回数の上限
 * @param wait 待ち方
 * @returns 成り立ったら `true`。回数を使い切ったら `false`
 */
async function until(cond: () => boolean, ticks: number, wait: Wait): Promise<boolean> {
  for (let i = 0; i < ticks; i++) {
    if (cond()) {
      return true;
    }
    await wait(TICK_MS);
  }
  return cond();
}
