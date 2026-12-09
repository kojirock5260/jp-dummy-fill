// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { collect, hasValue, precedingText, visible } from "../../src/presentation/collect";

/**
 * jsdom はレイアウトを計算しないので、既定の見え方判定では全部が見えない扱いになる。
 * ここでは「見える」と答えるものを渡し、見え方そのものは最後に別で見る。
 */
const all = () => collect(document, { isVisible: () => true });

/**
 * body を差し替える。
 *
 * @param html body の中身
 */
function mount(html: string): void {
  document.body.innerHTML = html;
}

/**
 * name で 1 欄を取る。
 *
 * @param name 欄の name
 * @returns その欄の FieldInfo
 */
function field(name: string) {
  const hit = all().find((c) => c.info.name === name);
  if (!hit) {
    throw new Error(`no field ${name}`);
  }
  return hit.info;
}

beforeEach(() => {
  mount("");
});

describe("collect / what is collected", () => {
  it("collects inputs, selects and textareas in DOM order with a running index", () => {
    mount('<input name="a"><select name="b"></select><textarea name="c"></textarea>');
    const got = all();
    expect(got.map((c) => c.info.name)).toEqual(["a", "b", "c"]);
    expect(got.map((c) => c.info.index)).toEqual([0, 1, 2]);
    expect(got.map((c) => c.info.tag)).toEqual(["input", "select", "textarea"]);
    expect(got.map((c) => c.info.type)).toEqual(["text", "", ""]);
  });

  it("leaves disabled and readonly fields out", () => {
    mount('<input name="a" disabled><input name="b" readonly><input name="c">');
    expect(all().map((c) => c.info.name)).toEqual(["c"]);
  });

  it("copies the attributes the rules look at", () => {
    mount(
      '<input name="zip" id="z" type="tel" autocomplete="postal-code" inputmode="numeric" pattern="\\d{7}" maxlength="7" placeholder="1000001" aria-label="郵便番号">',
    );
    expect(field("zip")).toMatchObject({
      id: "z",
      type: "tel",
      autocomplete: "postal-code",
      inputmode: "numeric",
      pattern: "\\d{7}",
      maxlength: 7,
      placeholder: "1000001",
      ariaLabel: "郵便番号",
    });
  });

  it("reads maxlength as null when it is not set", () => {
    mount('<input name="a"><textarea name="b"></textarea>');
    expect(field("a").maxlength).toBeNull();
    expect(field("b").maxlength).toBeNull();
  });

  it("reads min and max of a number input", () => {
    mount('<input name="n" type="number" min="1" max="12"><input name="m" type="number">');
    expect(field("n")).toMatchObject({ min: 1, max: 12 });
    expect(field("m")).toMatchObject({ min: null, max: null });
  });

  it("lowercases the input type", () => {
    mount('<input name="e" type="EMAIL">');
    expect(field("e").type).toBe("email");
  });
});

describe("collect / labels", () => {
  it("reads a label linked with for=", () => {
    mount('<label for="x">氏名</label><input id="x" name="n">');
    expect(field("n").label).toBe("氏名");
  });

  it("reads a wrapping label without the control's own text", () => {
    mount(
      '<label>都道府県 <select name="p"><option>北海道</option><option>東京都</option></select></label>',
    );
    expect(field("p").label).toBe("都道府県");
  });

  it("reads aria-labelledby", () => {
    mount('<span id="t">メールアドレス</span><input name="e" aria-labelledby="t">');
    expect(field("e").label).toBe("メールアドレス");
  });

  it("reads the text right before the field", () => {
    mount('<p>電話番号 <input name="t"></p>');
    expect(field("t").label).toBe("電話番号");
  });

  it("walks back over sibling controls and separators to a shared label", () => {
    mount(
      '<label>郵便番号</label><input name="zip1" maxlength="3"> - <input name="zip2" maxlength="4">',
    );
    expect(field("zip1").label).toBe("郵便番号");
    expect(field("zip2").label).toBe("郵便番号");
  });

  it("climbs to a th or dt in the row", () => {
    mount('<table><tr><th>会社名</th><td><input name="c"></td></tr></table>');
    expect(field("c").label).toBe("会社名");
    mount('<dl><dt>部署</dt><dd><input name="d"></dd></dl>');
    expect(field("d").label).toBe("部署");
  });

  it("joins several sources without repeating them", () => {
    mount(
      '<label for="x">氏名</label><label for="x">氏名</label><input id="x" name="n" aria-labelledby="y"><span id="y">必須</span>',
    );
    expect(field("n").label).toBe("氏名 必須");
  });

  it("does not take a long paragraph as a label", () => {
    mount(`<p>${"あ".repeat(80)}</p><input name="n">`);
    expect(field("n").label).toBe("");
  });

  it("stops at the form boundary instead of reading the page heading", () => {
    mount('<h1>お問い合わせ</h1><form><input name="n"></form>');
    expect(field("n").label).toBe("");
  });
});

describe("collect / select", () => {
  it("lists the options with value and text", () => {
    mount(
      '<select name="p"><option value="">選択</option><option value="13">東京都</option></select>',
    );
    expect(field("p").options).toEqual([
      { value: "", text: "選択" },
      { value: "13", text: "東京都" },
    ]);
  });

  it("does not count a placeholder option as a value", () => {
    mount(
      '<select name="p"><option value="">選択してください</option><option>東京都</option></select>',
    );
    expect(field("p").hasValue).toBe(false);
    expect(field("p").value).toBe("");
  });

  it("counts a real selection as a value", () => {
    mount(
      '<select name="p"><option value="">選択</option><option selected>大阪府</option></select>',
    );
    expect(field("p")).toMatchObject({ hasValue: true, value: "大阪府" });
  });
});

describe("collect / radio and checkbox", () => {
  it("folds a radio group into one field with the button labels as options", () => {
    mount(`
      <fieldset><legend>性別</legend>
        <label><input type="radio" name="g" value="m"> 男性</label>
        <label><input type="radio" name="g" value="f"> 女性</label>
      </fieldset>`);
    const got = all();
    expect(got).toHaveLength(1);
    expect(got[0].info).toMatchObject({
      type: "radio",
      name: "g",
      label: "性別",
      options: [
        { value: "m", text: "男性" },
        { value: "f", text: "女性" },
      ],
      checked: false,
      hasValue: false,
    });
    expect(got[0].radios).toHaveLength(2);
  });

  it("reads the option text from the text after an unlabeled radio", () => {
    mount(
      '<p>性別</p><input type="radio" name="g" value="m"> 男性 <input type="radio" name="g" value="f"> 女性',
    );
    expect(field("g").options.map((o) => o.text)).toEqual(["男性", "女性"]);
    expect(field("g").label).toBe("性別");
  });

  it("reports the checked radio as the value", () => {
    mount('<input type="radio" name="g" value="m"><input type="radio" name="g" value="f" checked>');
    expect(field("g")).toMatchObject({ checked: true, hasValue: true, value: "f" });
  });

  it("keeps radios with the same name in different forms apart", () => {
    mount(
      '<form><input type="radio" name="g" value="1"></form><form><input type="radio" name="g" value="2"></form>',
    );
    expect(all()).toHaveLength(2);
  });

  it("reads a checkbox with its label and checked state", () => {
    mount('<label><input type="checkbox" name="agree" checked> 同意する</label>');
    expect(field("agree")).toMatchObject({
      type: "checkbox",
      label: "同意する",
      checked: true,
      hasValue: true,
    });
  });
});

describe("hasValue", () => {
  it("treats whitespace as empty", () => {
    mount('<input name="a" value="  ">');
    expect(hasValue(document.querySelector("input") as HTMLInputElement)).toBe(false);
  });

  it("sees a typed value", () => {
    mount('<input name="a" value="山田">');
    expect(hasValue(document.querySelector("input") as HTMLInputElement)).toBe(true);
  });
});

describe("precedingText", () => {
  it("ignores separators between split fields", () => {
    mount('<span>電話</span><input name="a"> - <input name="b">');
    const b = document.querySelector('[name="b"]') as Element;
    expect(precedingText(b)).toBe("電話");
  });

  it("returns empty when there is nothing before", () => {
    mount('<input name="a">');
    expect(precedingText(document.querySelector("input") as Element)).toBe("");
  });
});

describe("visible", () => {
  it("treats type=hidden as invisible", () => {
    mount('<input type="hidden" name="h">');
    expect(visible(document.querySelector("input") as Element)).toBe(false);
  });

  it("treats an element with no layout boxes as invisible (jsdom has none)", () => {
    mount('<input name="a">');
    expect(visible(document.querySelector("input") as Element)).toBe(false);
  });

  it("is what collect uses by default", () => {
    mount('<input name="a">');
    expect(collect(document)[0].info.visible).toBe(false);
  });
});

describe("collect / label leakage between neighbors", () => {
  it("does not give a labeled checkbox the text of the checkbox before it", () => {
    mount(`
      <label><input type="checkbox" name="agree"> 利用規約に同意する</label>
      <label><input type="checkbox" name="news"> メールマガジンを受け取る</label>`);
    expect(field("agree").label).toBe("利用規約に同意する");
    expect(field("news").label).toBe("メールマガジンを受け取る");
  });

  it("still uses the preceding text for a field without a label of its own", () => {
    mount('<label for="a">氏名</label><input id="a" name="a"><p>電話</p><input name="b">');
    expect(field("a").label).toBe("氏名");
    expect(field("b").label).toBe("電話");
  });

  it("prefers the legend for a radio group and ignores text before the fieldset", () => {
    mount(`<p>お客様情報</p>
      <fieldset><legend>性別</legend>
        <label><input type="radio" name="g" value="m"> 男性</label>
      </fieldset>`);
    expect(field("g").label).toBe("性別");
  });
});

describe("collect / lessons from real forms", () => {
  it("adds the row header even when a note sits right before the field", () => {
    mount(
      '<table><tr><th>必須ユーザID</th><td>&lt;6文字以上・半角英数字&gt; 数字だけにすることはできません<input name="u"></td></tr></table>',
    );
    expect(field("u").label).toContain("必須ユーザID");
    expect(field("u").label).toContain("数字だけにすることはできません");
  });

  it("adds the row header to a labeled field too", () => {
    mount(
      '<table><tr><th>会社名</th><td><label for="c">会社名（正式名称）</label><input id="c" name="c"></td></tr></table>',
    );
    expect(field("c").label).toBe("会社名（正式名称） 会社名");
  });

  it("leaves the site search form alone", () => {
    mount(`
      <form role="search"><input name="q"><select name="category"><option>全て</option></select></form>
      <form><select name="category_id"><option>全て</option></select><input type="search" name="name"></form>
      <form><input name="email"></form>`);
    expect(all().map((c) => c.info.name)).toEqual(["email"]);
  });

  it("treats anything under aria-hidden as invisible", () => {
    mount('<div aria-hidden="true"><input name="a"></div>');
    expect(visible(document.querySelector("input") as Element)).toBe(false);
  });
});

/**
 * `widget` を持つ欄だけを取る。部品が送信用に隠して置く素の input は、テストの
 * 「全部見える」判定では欄として集まるので、ここで除く。
 *
 * @returns 部品として集まった欄
 */
const widgets = () => all().filter((c) => c.widget !== undefined);

describe("collect / role=radio", () => {
  it("collects a Google Forms radio group as one radio field", () => {
    mount(`
      <div id="q">chouxを何で知りましたか？ *</div>
      <div role="radiogroup" aria-labelledby="q missing" aria-required="true">
        <label for="i6"><div id="i6" role="radio" aria-label="Webで知った" data-value="Webで知った" aria-checked="false"></div><span>Webで知った</span></label>
        <label for="i9"><div id="i9" role="radio" aria-label="雑誌で知った" data-value="雑誌で知った" aria-checked="true"></div><span>雑誌で知った</span></label>
        <label for="i12"><div id="i12" role="radio" data-value="__other_option__" aria-checked="false"></div><span>その他:</span></label>
      </div>`);
    const got = widgets();
    expect(got).toHaveLength(1);
    const { info } = got[0];
    expect([info.tag, info.type]).toEqual(["input", "radio"]);
    expect(info.label).toBe("chouxを何で知りましたか？ *");
    expect(info.options).toEqual([
      { value: "Webで知った", text: "Webで知った" },
      { value: "雑誌で知った", text: "雑誌で知った" },
      { value: "__other_option__", text: "その他:" },
    ]);
    expect([info.hasValue, info.checked, info.value]).toEqual([true, true, "雑誌で知った"]);
    expect(got[0].items?.map((r) => r.id)).toEqual(["i6", "i9", "i12"]);
  });

  it("reads Radix radios: value from the button, text from its label, name from the hidden input", () => {
    mount(`
      <div id="gl">性別</div>
      <div role="radiogroup" aria-labelledby="gl">
        <button type="button" role="radio" aria-checked="false" value="male" id="g-m"></button>
        <input aria-hidden="true" tabindex="-1" type="radio" value="male" name="gender">
        <label for="g-m">男性</label>
        <button type="button" role="radio" aria-checked="false" value="female" id="g-f"></button>
        <input aria-hidden="true" tabindex="-1" type="radio" value="female" name="gender">
        <label for="g-f">女性</label>
      </div>`);
    const { info } = widgets()[0];
    expect(info.name).toBe("gender");
    expect(info.label).toBe("性別");
    expect(info.options).toEqual([
      { value: "male", text: "男性" },
      { value: "female", text: "女性" },
    ]);
    expect(info.hasValue).toBe(false);
  });

  it("reads Headless UI radios, which name each option with aria-labelledby", () => {
    mount(`
      <label>性別</label>
      <div role="radiogroup">
        <div><span id="c1" role="radio" aria-checked="false" aria-labelledby="l1"></span><label id="l1" for="c1">男性</label></div>
        <div><span id="c2" role="radio" aria-checked="false" aria-labelledby="l2"></span><label id="l2" for="c2">女性</label></div>
      </div>`);
    const { info } = widgets()[0];
    expect(info.label).toBe("性別");
    expect(info.options).toEqual([
      { value: "男性", text: "男性" },
      { value: "女性", text: "女性" },
    ]);
  });

  it("leaves out disabled radios, and native inputs that only declare the role", () => {
    mount(`
      <div role="radiogroup" aria-label="プラン">
        <div role="radio" aria-checked="false" data-value="a">A</div>
        <div role="radio" aria-checked="false" data-value="b" aria-disabled="true">B</div>
        <button role="radio" aria-checked="false" value="c" data-disabled="">C</button>
      </div>
      <input type="radio" role="radio" name="native" value="x">`);
    expect(widgets()[0].info.options.map((o) => o.value)).toEqual(["a"]);
    expect(all().filter((c) => c.info.name === "native")).toHaveLength(1);
    expect(all().find((c) => c.info.name === "native")?.widget).toBeUndefined();
  });
});

describe("collect / role=checkbox", () => {
  it("collects a checkbox drawn with a div, with its text and state", () => {
    mount(`
      <div role="checkbox" aria-checked="false" aria-label="利用規約に同意する" tabindex="0"></div>
      <span id="c" role="checkbox" aria-checked="true" aria-labelledby="cl"></span><span id="cl">メールマガジンを受け取る</span>
      <div role="checkbox" aria-checked="mixed">すべて選択</div>`);
    const got = widgets().map((c) => c.info);
    expect(got.map((f) => [f.tag, f.type])).toEqual(Array(3).fill(["input", "checkbox"]));
    expect(got.map((f) => f.label)).toEqual([
      "利用規約に同意する",
      "メールマガジンを受け取る",
      "すべて選択",
    ]);
    expect(got.map((f) => f.checked)).toEqual([false, true, false]);
    expect(got.map((f) => f.hasValue)).toEqual([false, true, false]);
  });

  it("reads a Radix checkbox: label by for=, name from the hidden input next to it", () => {
    mount(`
      <button type="button" role="checkbox" aria-checked="false" value="on" id="agree"></button>
      <input aria-hidden="true" tabindex="-1" type="checkbox" value="on" name="agree">
      <label for="agree">利用規約に同意する</label>`);
    const { info } = widgets()[0];
    expect(info.name).toBe("agree");
    expect(info.label).toBe("利用規約に同意する");
  });
});

describe("collect / selects drawn by a component library", () => {
  it("collects a MUI Select: the div is the field, the hidden input gives name and value", () => {
    mount(`
      <label id="pl">都道府県</label>
      <div class="MuiInputBase-root">
        <div tabindex="0" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-labelledby="pl" id="pref"><span aria-hidden="true">​</span></div>
        <input aria-hidden="true" tabindex="-1" class="MuiSelect-nativeInput" value="" name="pref">
      </div>`);
    const got = widgets();
    expect(got).toHaveLength(1);
    const { info } = got[0];
    expect([info.tag, info.type, info.name, info.id]).toEqual(["select", "", "pref", "pref"]);
    expect(info.label).toBe("都道府県");
    expect([info.hasValue, info.value, info.options]).toEqual([false, "", []]);
    expect(got[0].widget).toBe("select");
  });

  it("reads the chosen value of a MUI Select, so that a chosen prefecture can decide the address", () => {
    mount(`
      <div>
        <div role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-label="都道府県">大阪府</div>
        <input aria-hidden="true" value="27" name="pref">
      </div>`);
    const { info } = widgets()[0];
    expect(info.hasValue).toBe(true);
    expect(info.value).toBe("27");
    expect(info.options).toEqual([{ value: "27", text: "大阪府" }]);
  });

  it("reads all the options of a Radix Select from the native select it hides", () => {
    mount(`
      <label for="job">ご職業</label>
      <button type="button" role="combobox" aria-expanded="false" aria-autocomplete="none" data-placeholder="" id="job"><span>選択してください</span><span aria-hidden="true">▾</span></button>
      <select aria-hidden="true" tabindex="-1" name="job">
        <option value=""></option><option value="employee">会社員</option><option value="student">学生</option>
      </select>`);
    const { info } = widgets()[0];
    expect(info.label).toBe("ご職業");
    expect(info.name).toBe("job");
    expect(info.options).toEqual([
      { value: "employee", text: "会社員" },
      { value: "student", text: "学生" },
    ]);
    expect(info.hasValue).toBe(false);
  });

  it("collects a Headless UI Listbox, whose button names itself in aria-labelledby", () => {
    mount(`
      <label id="l">都道府県</label>
      <button id="b" type="button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="l b">選択してください</button>
      <span hidden><input hidden readonly type="hidden"><input hidden readonly type="hidden" value="" name="pref"></span>`);
    const { info } = widgets()[0];
    expect(info.label).toBe("都道府県");
    expect(info.name).toBe("pref");
    expect(info.hasValue).toBe(false);
  });

  it("takes what the trigger shows as the value when nothing carries it", () => {
    mount(`
      <label id="l">都道府県</label>
      <button id="b" type="button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="l b">京都府</button>`);
    const { info } = widgets()[0];
    expect([info.hasValue, info.value]).toEqual([true, "京都府"]);
    expect(info.options).toEqual([{ value: "京都府", text: "京都府" }]);
  });

  it("collects the inner input of a Vuetify select once, not the wrapper with the same role", () => {
    mount(`
      <div class="v-field" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="m">
        <label class="v-label" aria-hidden="true">都道府県</label>
        <label class="v-label" id="i-label" for="i">都道府県</label>
        <input size="1" role="combobox" type="text" aria-labelledby="i-label" id="i" inputmode="none" aria-expanded="false" aria-controls="m" value="">
      </div>`);
    const got = all();
    expect(got).toHaveLength(1);
    expect(got[0].widget).toBe("select");
    expect((got[0].el as HTMLElement).tagName).toBe("INPUT");
    expect(got[0].info.label).toBe("都道府県");
  });

  it("collects a readonly input that opens a listbox (Ant Design, Element Plus)", () => {
    mount(`
      <label for="pref">都道府県</label>
      <input id="pref" readonly autocomplete="new-password" role="combobox" aria-expanded="false" aria-haspopup="listbox" type="text" value="">`);
    const { info } = widgets()[0];
    expect(info.tag).toBe("select");
    expect(info.label).toBe("都道府県");
    // Ant Design は補完を止めるために new-password を入れている。パスワード欄ではない。
    expect(info.autocomplete).toBe("");
  });

  it("still leaves an ordinary readonly input alone", () => {
    mount(
      '<input name="a" readonly value="x"><input name="date" readonly role="combobox" aria-haspopup="dialog">',
    );
    expect(all()).toHaveLength(0);
  });

  it("keeps a combobox you can type into as a text field, and skips its wrapper", () => {
    mount(`
      <div role="combobox" aria-haspopup="listbox" aria-expanded="false">
        <input type="text" name="city" role="combobox" aria-autocomplete="list">
      </div>`);
    const got = all();
    expect(got).toHaveLength(1);
    expect(got[0].widget).toBeUndefined();
    expect([got[0].info.tag, got[0].info.name]).toEqual(["input", "city"]);
  });

  it("does not take a hidden input further away for the carrier", () => {
    mount(`
      <button role="combobox" aria-expanded="false" id="s">選択してください</button>
      <p>注意書き</p>
      <input type="hidden" name="csrf_token" value="abc">`);
    expect(widgets()[0].info.name).toBe("");
  });

  it("leaves out a disabled trigger", () => {
    mount(`
      <div role="combobox" aria-haspopup="listbox" aria-disabled="true">x</div>
      <button role="combobox" disabled>y</button>`);
    expect(all()).toHaveLength(0);
  });

  it("does not mistake a form with a combobox of type=search for the site search", () => {
    // Ant Design 5 の Select は引き金が type=search。
    mount(`
      <form>
        <input name="email">
        <input type="search" readonly role="combobox" aria-haspopup="listbox" aria-expanded="false">
      </form>`);
    expect(all().map((c) => c.info.tag)).toEqual(["input", "select"]);
  });

  it("still leaves a site search with suggestions alone", () => {
    // 候補を出す検索窓は、打てる type=search の combobox。引き金ではないので検索フォームのまま。
    mount(`
      <form action="/search">
        <select name="category"><option value="">すべて</option><option value="1">本</option></select>
        <input type="search" name="q" role="combobox" aria-autocomplete="list">
        <input name="area">
      </form>
      <form><input name="email"></form>`);
    expect(all().map((c) => c.info.name)).toEqual(["email"]);
  });
});

describe("collect / inputs hidden behind a drawn control", () => {
  /** label だけが見えるページ。input は透明か大きさ 0。 */
  const labelsOnly = () => collect(document, { isVisible: (el) => el.tagName === "LABEL" });

  it("counts a checkbox as visible when its label is", () => {
    mount(`
      <label><input type="checkbox" name="agree"> 利用規約に同意する</label>
      <input type="checkbox" id="n" name="news"><label for="n">メールマガジン</label>
      <input type="checkbox" name="trap">`);
    const got = labelsOnly();
    expect(got.map((c) => [c.info.name, c.info.visible])).toEqual([
      ["agree", true],
      ["news", true],
      ["trap", false],
    ]);
  });

  it("counts a radio group as visible when any of its labels is", () => {
    mount(`
      <label><input type="radio" name="g" value="m"> 男性</label>
      <label><input type="radio" name="g" value="f"> 女性</label>`);
    expect(labelsOnly()[0].info.visible).toBe(true);
  });

  it("does not extend that to text fields: a transparent text field is a honeypot", () => {
    mount('<label><input name="website"> サイト</label>');
    expect(labelsOnly()[0].info.visible).toBe(false);
  });

  it("keeps the input Radix hides for form submission out, label or not", () => {
    mount(`
      <label>
        <button type="button" role="checkbox" aria-checked="false"></button>
        <input aria-hidden="true" type="checkbox" name="agree"> 同意する
      </label>`);
    const got = labelsOnly();
    expect(got.find((c) => c.info.name === "agree" && !c.widget)?.info.visible).toBe(false);
    expect(got.find((c) => c.widget === "checkbox")?.info.visible).toBe(true);
  });

  it("counts a select trigger as visible when the input is hidden but its frame is not", () => {
    // Vuetify は値が選ばれると input を透明にして、選んだ文字を別の要素に描く。
    mount(`
      <div class="v-field" role="combobox">
        <div class="v-field__input"><input role="combobox" inputmode="none" value="東京都"></div>
      </div>`);
    const got = collect(document, { isVisible: (el) => el.classList.contains("v-field") });
    expect(got[0].info.visible).toBe(true);
  });
});

describe("collect / the label of a native radio group", () => {
  it("reads the label a radiogroup points at (MUI, Vuetify)", () => {
    mount(`
      <label id="gl">性別</label>
      <div role="radiogroup" aria-labelledby="gl">
        <label><input type="radio" name="gender" value="male">男性</label>
        <label><input type="radio" name="gender" value="female">女性</label>
      </div>`);
    expect(field("gender").label).toBe("性別");
  });

  it("reads a label whose for= points at the group (Ant Design)", () => {
    mount(`
      <label for="gender">性別</label>
      <div role="radiogroup" id="gender">
        <label><input type="radio" name="gender" value="male">男性</label>
      </div>`);
    expect(field("gender").label).toBe("性別");
  });
});
