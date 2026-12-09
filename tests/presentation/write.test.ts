// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Plan } from "../../src/domain/plan";
import { collect } from "../../src/presentation/collect";
import {
  AUTOFILL_WAIT_MS,
  check,
  selectOption,
  setValue,
  writeAddress,
  writeOne,
  writePlan,
  writeSelects,
} from "../../src/presentation/write";

/** 待たずに進む。テストでは 300ms を待つ意味が無い。 */
const now = async (): Promise<void> => {};

/**
 * body を差し替えて集める。
 *
 * @param html body の中身
 * @returns 集めた欄
 */
function mount(html: string) {
  document.body.innerHTML = html;
  return collect(document, { isVisible: () => true });
}

/**
 * 欄の名前 → 値 の表から計画を作る。人物は使わないので最小限。
 *
 * @param collected 集めた欄
 * @param values name ごとの値と欄種
 * @param appendix 番地追記の材料
 * @returns 計画
 */
function planOf(
  collected: ReturnType<typeof collect>,
  values: Record<string, { kind: Plan["entries"][number]["kind"]; value: string | null }>,
  appendix: Plan["appendix"] = { endsWith: "霞が関", add: "1-2-3" },
): Plan {
  return {
    person: {} as Plan["person"],
    appendix,
    entries: collected.map((c) => ({
      index: c.info.index,
      kind: values[c.info.name]?.kind ?? "skip",
      value: values[c.info.name]?.value ?? null,
    })),
  };
}

const input = (name: string): HTMLInputElement =>
  document.querySelector(`[name="${name}"]`) as HTMLInputElement;

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("setValue", () => {
  it("sets the value and fires input, change and blur in that order", () => {
    document.body.innerHTML = '<input name="a">';
    const el = input("a");
    const seen: string[] = [];
    for (const type of ["input", "change", "blur", "keydown", "keyup"]) {
      el.addEventListener(type, () => seen.push(type));
    }
    setValue(el, "山田");
    expect(el.value).toBe("山田");
    expect(seen).toEqual(["input", "change", "blur"]);
  });

  it("bubbles input and change so a listener on the form sees them", () => {
    document.body.innerHTML = '<form><input name="a"></form>';
    const seen: string[] = [];
    (document.querySelector("form") as HTMLFormElement).addEventListener("input", () =>
      seen.push("input"),
    );
    setValue(input("a"), "x");
    expect(seen).toEqual(["input"]);
  });

  it("bypasses a value setter defined on the instance, the way React tracks values", () => {
    document.body.innerHTML = '<input name="a">';
    const el = input("a");
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    let tracked = "";
    Object.defineProperty(el, "value", {
      configurable: true,
      get() {
        return native?.get?.call(this);
      },
      set(v: string) {
        tracked = v;
        native?.set?.call(this, v);
      },
    });
    setValue(el, "山田");
    expect(el.value).toBe("山田");
    // React が覚えている「最後に自分が入れた値」は古いままなので、変化として拾われる。
    expect(tracked).toBe("");
  });

  it("works on a textarea", () => {
    document.body.innerHTML = '<textarea name="t"></textarea>';
    const el = document.querySelector("textarea") as HTMLTextAreaElement;
    setValue(el, "本文");
    expect(el.value).toBe("本文");
  });
});

describe("selectOption", () => {
  const html =
    '<select name="p"><option value="">選択</option><option value="13">東京都</option><option value="27">大阪府</option></select>';

  it("selects by value", () => {
    document.body.innerHTML = html;
    const el = document.querySelector("select") as HTMLSelectElement;
    expect(selectOption(el, "27")).toBe(true);
    expect(el.value).toBe("27");
  });

  it("falls back to the text, then to a partial match", () => {
    document.body.innerHTML = html;
    const el = document.querySelector("select") as HTMLSelectElement;
    expect(selectOption(el, "東京都")).toBe(true);
    expect(el.value).toBe("13");
    expect(selectOption(el, "大阪")).toBe(true);
    expect(el.value).toBe("27");
  });

  it("reports false and leaves the select alone when nothing matches", () => {
    document.body.innerHTML = html;
    const el = document.querySelector("select") as HTMLSelectElement;
    expect(selectOption(el, "沖縄県")).toBe(false);
    expect(el.value).toBe("");
  });

  it("fires change", () => {
    document.body.innerHTML = html;
    const el = document.querySelector("select") as HTMLSelectElement;
    const onChange = vi.fn();
    el.addEventListener("change", onChange);
    selectOption(el, "13");
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("check", () => {
  it("clicks the box, so that the browser fires input and change", () => {
    document.body.innerHTML = '<input type="checkbox" name="c">';
    const el = input("c");
    const seen: string[] = [];
    for (const type of ["click", "input", "change", "blur"]) {
      el.addEventListener(type, () => seen.push(type));
    }
    check(el);
    expect(el.checked).toBe(true);
    // React は checkbox / radio の変化を click でしか拾わない。
    expect(seen).toEqual(["click", "input", "change", "blur"]);
  });

  it("leaves a box that is already on alone (a click would turn it off)", () => {
    document.body.innerHTML = '<input type="checkbox" name="c" checked>';
    const el = input("c");
    const onClick = vi.fn();
    el.addEventListener("click", onClick);
    check(el);
    expect(el.checked).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("clicks the input, not the label around it", () => {
    document.body.innerHTML =
      '<label><input type="checkbox" name="c"> <a href="#terms">規約</a>に同意する</label>';
    const onLink = vi.fn();
    (document.querySelector("a") as HTMLAnchorElement).addEventListener("click", onLink);
    check(input("c"));
    expect(input("c").checked).toBe(true);
    expect(onLink).not.toHaveBeenCalled();
  });

  it("sets the value directly when the page cancels the click", () => {
    document.body.innerHTML = '<input type="checkbox" name="c">';
    const el = input("c");
    el.addEventListener("click", (e) => e.preventDefault());
    const onChange = vi.fn();
    el.addEventListener("change", onChange);
    check(el);
    expect(el.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("checks a radio and unchecks the others in its group", () => {
    document.body.innerHTML =
      '<input type="radio" name="g" value="a" checked><input type="radio" name="g" value="b">';
    const [a, b] = [...document.querySelectorAll<HTMLInputElement>("input")];
    const onChange = vi.fn();
    b.addEventListener("change", onChange);
    check(b);
    expect(a.checked).toBe(false);
    expect(b.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("writePlan", () => {
  it("writes every planned value and counts them", async () => {
    const c = mount('<input name="a"><input name="b"><textarea name="t"></textarea>');
    const n = await writePlan(
      c,
      planOf(c, {
        a: { kind: "name_family", value: "山田" },
        b: { kind: "name_given", value: "太郎" },
        t: { kind: "message", value: "本文" },
      }),
      now,
    );
    expect(n).toBe(3);
    expect(input("a").value).toBe("山田");
    expect(input("b").value).toBe("太郎");
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe("本文");
  });

  it("skips fields that already have a value, and does not count them", async () => {
    const c = mount('<input name="a" value="既存"><input name="b">');
    const n = await writePlan(
      c,
      planOf(c, {
        a: { kind: "name_family", value: "山田" },
        b: { kind: "name_given", value: "太郎" },
      }),
      now,
    );
    expect(n).toBe(1);
    expect(input("a").value).toBe("既存");
  });

  it("skips entries with a null value", async () => {
    const c = mount('<input name="a"><input type="checkbox" name="news">');
    const n = await writePlan(
      c,
      planOf(c, { a: { kind: "text", value: null }, news: { kind: "checkbox", value: null } }),
      now,
    );
    expect(n).toBe(0);
    expect(input("news").checked).toBe(false);
  });

  it("writes the postal code first, waits, then writes the rest", async () => {
    const c = mount('<input name="name"><input name="zip1"><input name="zip2">');
    const order: string[] = [];
    for (const el of document.querySelectorAll("input")) {
      el.addEventListener("input", () => order.push(el.name));
    }
    const wait = vi.fn(async (_ms: number) => {
      order.push("wait");
    });
    await writePlan(
      c,
      planOf(c, {
        name: { kind: "name_full", value: "山田 太郎" },
        zip1: { kind: "postal_1", value: "100" },
        zip2: { kind: "postal_2", value: "0013" },
      }),
      wait,
    );
    expect(order).toEqual(["zip1", "zip2", "wait", "name"]);
    expect(wait).toHaveBeenCalledWith(AUTOFILL_WAIT_MS);
  });

  it("does not wait when there is no postal field", async () => {
    const c = mount('<input name="name">');
    const wait = vi.fn(async () => {});
    await writePlan(c, planOf(c, { name: { kind: "name_full", value: "x" } }), wait);
    expect(wait).not.toHaveBeenCalled();
  });

  it("lets a postal-code autocomplete fill the address, then appends the block once", async () => {
    const c = mount('<input name="zip"><input name="pref"><input name="town">');
    // yubinbango の代わり。郵便番号が入ったら町域までを埋める。
    input("zip").addEventListener("change", () => {
      input("pref").value = "東京都";
      input("town").value = "千代田区霞が関";
    });
    const n = await writePlan(
      c,
      planOf(
        c,
        {
          zip: { kind: "postal", value: "100-0013" },
          pref: { kind: "prefecture", value: "東京都" },
          town: { kind: "town", value: "千代田区霞が関1-2-3 霞が関ビル 403" },
        },
        { endsWith: "霞が関", add: "1-2-3 霞が関ビル 403" },
      ),
      now,
    );
    expect(input("town").value).toBe("千代田区霞が関1-2-3 霞が関ビル 403");
    expect(input("pref").value).toBe("東京都");
    // 郵便番号 1 つと、番地を足した町域 1 つ。補完が埋めた都道府県は数えない。
    expect(n).toBe(2);
  });

  it("does not append to an address the user wrote, or one that already has a block", async () => {
    const c = mount(
      '<input name="a" value="千代田区霞が関1-2-3"><input name="b" value="千代田区永田町">',
    );
    const n = await writePlan(
      c,
      planOf(c, {
        a: { kind: "town", value: "x" },
        b: { kind: "town", value: "x" },
      }),
      now,
    );
    expect(n).toBe(0);
    expect(input("a").value).toBe("千代田区霞が関1-2-3");
    expect(input("b").value).toBe("千代田区永田町");
  });

  it("selects an option, checks a radio by value and turns a checkbox on", async () => {
    const c = mount(`
      <select name="p"><option value="">選択</option><option value="13">東京都</option></select>
      <input type="radio" name="g" value="m"><input type="radio" name="g" value="f">
      <input type="checkbox" name="agree">`);
    const n = await writePlan(
      c,
      planOf(c, {
        p: { kind: "prefecture", value: "13" },
        g: { kind: "gender", value: "f" },
        agree: { kind: "agree", value: "on" },
      }),
      now,
    );
    expect(n).toBe(3);
    expect((document.querySelector("select") as HTMLSelectElement).value).toBe("13");
    expect(input("g").checked).toBe(false);
    expect((document.querySelector('[value="f"]') as HTMLInputElement).checked).toBe(true);
    expect(input("agree").checked).toBe(true);
  });

  it("leaves a radio group alone when one is already checked", async () => {
    const c = mount(
      '<input type="radio" name="g" value="m" checked><input type="radio" name="g" value="f">',
    );
    const n = await writePlan(c, planOf(c, { g: { kind: "gender", value: "f" } }), now);
    expect(n).toBe(0);
    expect(input("g").checked).toBe(true);
  });
});

describe("writeOne", () => {
  it("overwrites an existing value, unlike the automatic fill", () => {
    const c = mount('<input name="a" value="テスト入力">');
    expect(writeOne(c[0], "千代田区")).toBe(true);
    expect(input("a").value).toBe("千代田区");
  });

  it("moves a radio group to the chosen option even when another is checked", () => {
    const c = mount(
      '<input type="radio" name="g" value="m" checked><input type="radio" name="g" value="f">',
    );
    expect(writeOne(c[0], "f")).toBe(true);
    expect(input("g").checked).toBe(false);
    expect((document.querySelector('[value="f"]') as HTMLInputElement).checked).toBe(true);
  });

  it("changes a select that already has a selection", () => {
    const c = mount(
      '<select name="p"><option value="13" selected>東京都</option><option value="27">大阪府</option></select>',
    );
    expect(writeOne(c[0], "27")).toBe(true);
    expect((document.querySelector("select") as HTMLSelectElement).value).toBe("27");
  });

  it("reports false when a radio group has no such option", () => {
    const c = mount('<input type="radio" name="g" value="m">');
    expect(writeOne(c[0], "f")).toBe(false);
  });

  it("fires input and change so the page notices the overwrite", () => {
    const c = mount('<input name="a" value="old">');
    const seen: string[] = [];
    input("a").addEventListener("input", () => seen.push("input"));
    input("a").addEventListener("change", () => seen.push("change"));
    writeOne(c[0], "new");
    expect(seen).toEqual(["input", "change"]);
  });
});

describe("writeAddress", () => {
  it("rewrites the address fields on a filled page and leaves the rest alone", () => {
    const c = mount(
      '<input name="sei" value="阿部"><input name="zip" value="100-0013"><input name="pref" value="東京都"><input name="city" value="千代田区"><input name="email" value="x@example.jp">',
    );
    const n = writeAddress(
      c,
      planOf(c, {
        sei: { kind: "name_family", value: "阿部" },
        zip: { kind: "postal", value: "907-0012" },
        pref: { kind: "prefecture", value: "沖縄県" },
        city: { kind: "city", value: "石垣市" },
        email: { kind: "email", value: "y@example.jp" },
      }),
    );
    expect(n).toBe(3);
    expect(input("zip").value).toBe("907-0012");
    expect(input("pref").value).toBe("沖縄県");
    expect(input("city").value).toBe("石垣市");
    expect(input("sei").value).toBe("阿部");
    expect(input("email").value).toBe("x@example.jp");
  });

  it("writes the postal code before the other address fields", () => {
    const c = mount('<input name="city" value="a"><input name="zip" value="b">');
    const order: string[] = [];
    for (const el of document.querySelectorAll("input")) {
      el.addEventListener("input", () => order.push(el.name));
    }
    writeAddress(
      c,
      planOf(c, {
        city: { kind: "city", value: "石垣市" },
        zip: { kind: "postal", value: "907-0012" },
      }),
    );
    expect(order).toEqual(["zip", "city"]);
  });

  it("includes the fax number, which follows the area code", () => {
    const c = mount(
      '<input name="fax" value="03-1234-5678"><input name="tel" value="090-0000-0000">',
    );
    writeAddress(
      c,
      planOf(c, {
        fax: { kind: "fax", value: "0980-12-3456" },
        tel: { kind: "tel", value: "090-1111-2222" },
      }),
    );
    expect(input("fax").value).toBe("0980-12-3456");
    expect(input("tel").value).toBe("090-0000-0000");
  });
});

/**
 * ARIA の部品を、押すと切り替わるようにする。ページの JS の代わり。
 *
 * radio は押したものだけが ON、checkbox は押すたびに反転する。
 */
function wire(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[role="radio"]')) {
    el.addEventListener("click", () => {
      for (const other of el.parentElement?.querySelectorAll('[role="radio"]') ?? []) {
        other.setAttribute("aria-checked", String(other === el));
      }
    });
  }
  for (const el of document.querySelectorAll<HTMLElement>('[role="checkbox"]')) {
    el.addEventListener("click", () => {
      el.setAttribute("aria-checked", String(el.getAttribute("aria-checked") !== "true"));
    });
  }
}

const RADIOS = `
  <div role="radiogroup" aria-label="性別">
    <div role="radio" aria-checked="false" data-value="male" id="m">男性</div>
    <div role="radio" aria-checked="false" data-value="female" id="f">女性</div>
  </div>`;

const checked = (id: string): string | null =>
  (document.getElementById(id) as HTMLElement).getAttribute("aria-checked");

/**
 * 欄の位置 → 値 の表から計画を作る。部品には name が無いことが多いので、位置で引く。
 *
 * @param collected 集めた欄
 * @param values 位置ごとの値と欄種
 * @returns 計画
 */
function planAt(
  collected: ReturnType<typeof collect>,
  values: Record<number, { kind: Plan["entries"][number]["kind"]; value: string | null }>,
): Plan {
  return {
    person: {} as Plan["person"],
    appendix: { endsWith: "霞が関", add: "1-2-3" },
    entries: collected.map((c, i) => ({
      index: c.info.index,
      kind: values[i]?.kind ?? "skip",
      value: values[i]?.value ?? null,
    })),
  };
}

describe("writePlan / role=radio and role=checkbox", () => {
  it("presses the radio whose value is planned", async () => {
    const c = mount(RADIOS);
    wire();
    expect(await writePlan(c, planAt(c, { 0: { kind: "gender", value: "female" } }), now)).toBe(1);
    expect([checked("m"), checked("f")]).toEqual(["false", "true"]);
  });

  it("leaves a group that already has a choice", async () => {
    const c = mount(
      RADIOS.replace(
        'aria-checked="false" data-value="male"',
        'aria-checked="true" data-value="male"',
      ),
    );
    wire();
    expect(await writePlan(c, planAt(c, { 0: { kind: "gender", value: "female" } }), now)).toBe(0);
    expect([checked("m"), checked("f")]).toEqual(["true", "false"]);
  });

  it("moves the choice when a person picks the field by hand", () => {
    const c = mount(
      RADIOS.replace(
        'aria-checked="false" data-value="male"',
        'aria-checked="true" data-value="male"',
      ),
    );
    wire();
    expect(writeOne(c[0], "female")).toBe(true);
    expect([checked("m"), checked("f")]).toEqual(["false", "true"]);
    expect(writeOne(c[0], "other")).toBe(false);
  });

  it("does not press a radio that is already on (some groups let a second press clear it)", () => {
    const c = mount(
      RADIOS.replace(
        'aria-checked="false" data-value="male"',
        'aria-checked="true" data-value="male"',
      ),
    );
    const onClick = vi.fn();
    (document.getElementById("m") as HTMLElement).addEventListener("click", onClick);
    expect(writeOne(c[0], "male")).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("presses a checkbox that is off, and leaves one that is on", async () => {
    const c = mount(`
      <div role="checkbox" aria-checked="false" aria-label="利用規約に同意する" id="a"></div>
      <div role="checkbox" aria-checked="true" aria-label="個人情報の取り扱いに同意する" id="b"></div>`);
    wire();
    const plan = planAt(c, {
      0: { kind: "agree", value: "on" },
      1: { kind: "agree", value: "on" },
    });
    expect(await writePlan(c, plan, now)).toBe(1);
    expect([checked("a"), checked("b")]).toEqual(["true", "true"]);
  });

  it("sends the whole press, for the parts that listen to pointer or mouse events", async () => {
    const c = mount(
      '<button role="checkbox" aria-checked="false" aria-label="同意する" id="a"></button>',
    );
    const seen: string[] = [];
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      (document.getElementById("a") as HTMLElement).addEventListener(type, () => seen.push(type));
    }
    await writePlan(c, planAt(c, { 0: { kind: "agree", value: "on" } }), now);
    expect(seen).toEqual(["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
  });
});

/**
 * 押すと listbox を出し、選択肢を押すと値を持って閉じる、部品の select の真似。
 *
 * @param id 引き金の id
 * @param items 選択肢。[value, 表示]
 * @returns 今の値
 */
function wireSelect(id: string, items: [string, string][]): { value: string; opened: number } {
  const state = { value: "", opened: 0 };
  const trigger = document.getElementById(id) as HTMLElement;
  trigger.addEventListener("click", () => {
    state.opened += 1;
    const list = document.createElement("ul");
    list.setAttribute("role", "listbox");
    list.id = `${id}-list`;
    for (const [value, text] of items) {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", String(state.value === value));
      li.dataset.value = value;
      li.textContent = text;
      li.addEventListener("click", () => {
        state.value = value;
        list.remove();
        trigger.setAttribute("aria-expanded", "false");
      });
      list.append(li);
    }
    document.body.append(list);
    trigger.setAttribute("aria-controls", list.id);
    trigger.setAttribute("aria-expanded", "true");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.getElementById(`${id}-list`)?.remove();
      trigger.setAttribute("aria-expanded", "false");
    }
  });
  return state;
}

const SELECTS = `
  <input name="email">
  <button type="button" id="pref" aria-haspopup="listbox" aria-expanded="false" aria-label="都道府県">選択してください</button>
  <button type="button" id="job" aria-haspopup="listbox" aria-expanded="false" aria-label="ご職業">選択してください</button>`;

describe("writeSelects", () => {
  it("opens the selects it is told to, and presses what the caller decides from the options", async () => {
    const c = mount(SELECTS);
    const pref = wireSelect("pref", [
      ["13", "東京都"],
      ["27", "大阪府"],
    ]);
    const job = wireSelect("job", [
      ["a", "会社員"],
      ["b", "学生"],
    ]);
    const asked: [number, string[], string | null][] = [];
    const n = await writeSelects(
      c,
      [1, 2],
      (index, options, current) => {
        asked.push([index, options.map((o) => o.text), current]);
        return options[1].value;
      },
      false,
      now,
    );
    expect(n).toBe(2);
    expect([pref.value, job.value]).toEqual(["27", "b"]);
    expect(asked).toEqual([
      [1, ["東京都", "大阪府"], null],
      [2, ["会社員", "学生"], null],
    ]);
  });

  it("opens nothing it was not told to", async () => {
    const c = mount(SELECTS);
    const pref = wireSelect("pref", [["13", "東京都"]]);
    const job = wireSelect("job", [["a", "会社員"]]);
    expect(await writeSelects(c, [2], (_i, options) => options[0].value, false, now)).toBe(1);
    expect([pref.opened, job.opened]).toEqual([0, 1]);
  });

  it("ignores a position that is not a select drawn by a library", async () => {
    const c = mount(SELECTS);
    const resolve = vi.fn(() => "x");
    expect(await writeSelects(c, [0], resolve, false, now)).toBe(0);
    expect(resolve).not.toHaveBeenCalled();
    expect(input("email").value).toBe("");
  });

  it("does not count a select where nothing was chosen", async () => {
    const c = mount(SELECTS);
    const pref = wireSelect("pref", [["13", "東京都"]]);
    expect(await writeSelects(c, [1], () => null, false, now)).toBe(0);
    expect(pref.value).toBe("");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("picks again over a choice only when told to overwrite", async () => {
    const c = mount(SELECTS);
    const pref = wireSelect("pref", [
      ["13", "東京都"],
      ["47", "沖縄県"],
    ]);
    pref.value = "13";
    const to47 = (_i: number, _o: unknown, current: string | null) =>
      current === "13" ? "47" : null;
    expect(await writeSelects(c, [1], to47, false, now)).toBe(0);
    expect(pref.value).toBe("13");
    expect(await writeSelects(c, [1], to47, true, now)).toBe(1);
    expect(pref.value).toBe("47");
  });
});

describe("writePlan / selects drawn by a library", () => {
  it("leaves them to writeSelects: there is nowhere to put a value", async () => {
    const c = mount(SELECTS);
    const pref = wireSelect("pref", [["13", "東京都"]]);
    const plan = planAt(c, {
      0: { kind: "email", value: "a@example.com" },
      1: { kind: "prefecture", value: "13" },
    });
    expect(await writePlan(c, plan, now)).toBe(1);
    expect(pref.opened).toBe(0);
    expect(writeOne(c[1], "13")).toBe(false);
  });

  it("does not append a block number to one", async () => {
    const c = mount(
      '<input name="zip"><button type="button" id="town" aria-haspopup="listbox" aria-expanded="false" aria-label="町域">霞が関</button>',
    );
    const plan = planAt(c, {
      0: { kind: "postal", value: "1000013" },
      1: { kind: "town", value: null },
    });
    await writePlan(c, plan, now);
    expect((document.getElementById("town") as HTMLElement).textContent).toBe("霞が関");
  });
});
