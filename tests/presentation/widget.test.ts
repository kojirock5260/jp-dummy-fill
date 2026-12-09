// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldOption } from "../../src/domain/field";
import { pickOption, press } from "../../src/presentation/widget";

/** 待たずに進む。回数で数えているので、時計を進めなくても止まる。 */
const now = async (): Promise<void> => {};

type FakeOptions = {
  /** 開くイベント。MUI は mousedown、Radix は pointerdown、Headless UI は click */
  openOn?: "mousedown" | "pointerdown" | "click";
  /** 選ぶイベント */
  chooseOn?: "click" | "pointerup";
  /** 引き金が `aria-controls` で listbox を指すか */
  controls?: boolean;
  /** 引き金に `aria-expanded` を付けるか */
  expanded?: boolean;
  /** 選択肢に `data-value` を付けるか */
  dataValue?: boolean;
  /** 閉じても listbox を DOM に残すか（Vuetify、Element Plus） */
  keep?: boolean;
  /** 開いた直後の最初の pointerup を捨てるか（Radix） */
  swallow?: boolean;
  /** 最初から選ばれている value */
  value?: string;
  /** 選ばれている選択肢をもう一度押すと外れるか */
  toggle?: boolean;
  /** 選択肢。[value, 表示] */
  items?: [string, string][];
};

const PREFS: [string, string][] = [
  ["", "選択してください"],
  ["01", "北海道"],
  ["13", "東京都"],
  ["47", "沖縄県"],
];

/**
 * 部品の select の真似。押すと listbox を作り、選択肢を押すと値を持って閉じる。
 *
 * @param o 作り方
 * @returns 引き金と、今の値、選ばれた回数
 */
function fakeSelect(o: FakeOptions = {}) {
  const {
    openOn = "mousedown",
    chooseOn = "click",
    controls = true,
    expanded = true,
    dataValue = true,
    keep = false,
    swallow = false,
    toggle = false,
    items = PREFS,
  } = o;
  const state = { value: o.value ?? "", chosen: 0, opened: 0 };
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.setAttribute("aria-haspopup", "listbox");
  if (expanded) {
    trigger.setAttribute("aria-expanded", "false");
  }
  document.body.append(trigger);

  let list: HTMLElement | null = null;
  let guard = false;

  const close = (): void => {
    if (keep) {
      list?.setAttribute("hidden", "");
    } else {
      list?.remove();
      list = null;
    }
    if (expanded) {
      trigger.setAttribute("aria-expanded", "false");
    }
  };
  const open = (): void => {
    state.opened += 1;
    if (!list) {
      list = document.createElement("ul");
      list.setAttribute("role", "listbox");
      list.id = "lb";
      document.body.append(list);
    }
    list.removeAttribute("hidden");
    list.replaceChildren(
      ...items.map(([value, text]) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(state.value === value));
        if (dataValue) {
          li.dataset.value = value;
        }
        li.textContent = text;
        li.addEventListener(chooseOn, (e) => {
          if (chooseOn === "pointerup" && guard) {
            return;
          }
          e.stopPropagation();
          state.value = toggle && state.value === value ? "" : value;
          state.chosen += 1;
          close();
        });
        return li;
      }),
    );
    if (controls) {
      trigger.setAttribute("aria-controls", "lb");
    }
    if (expanded) {
      trigger.setAttribute("aria-expanded", "true");
    }
    if (swallow) {
      // 開いたあとで見張りを付ける。引き金を押した pointerup は通り、次の 1 回だけ捨てる。
      queueMicrotask(() => {
        guard = true;
      });
    }
  };
  trigger.addEventListener(openOn, () => {
    if (list && !list.hasAttribute("hidden")) {
      close();
    } else {
      open();
    }
  });
  document.addEventListener(
    "pointerup",
    () => {
      // 捕獲の段で見張りを外すので、その pointerup を受けた選択肢はまだ「捨てる」を見る。
      if (guard) {
        queueMicrotask(() => {
          guard = false;
        });
      }
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      close();
    }
  });
  return { trigger, state };
}

/**
 * 表示の文字で選ぶ決め方。渡された選択肢も控える。
 *
 * @param text 選びたい表示
 * @returns `pickOption` に渡す関数と、渡された選択肢
 */
function byText(text: string) {
  const seen: { options: FieldOption[] } = { options: [] };
  const choose = (options: FieldOption[]): string | null => {
    seen.options = options;
    return options.find((o) => o.text === text)?.value ?? null;
  };
  return { choose, seen };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("press", () => {
  it("fires the whole press, from pointerdown to click, on the element", () => {
    document.body.innerHTML = "<button>x</button>";
    const el = document.querySelector("button") as HTMLButtonElement;
    const seen: string[] = [];
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      el.addEventListener(type, (e) => seen.push(`${e.type}:${(e as MouseEvent).button}`));
    }
    press(el);
    expect(seen).toEqual(["pointerdown:0", "mousedown:0", "pointerup:0", "mouseup:0", "click:0"]);
  });

  it("bubbles, so that a handler on a wrapper sees it", () => {
    document.body.innerHTML = "<div><input></div>";
    const onDown = vi.fn();
    (document.querySelector("div") as HTMLElement).addEventListener("mousedown", onDown);
    press(document.querySelector("input") as HTMLElement);
    expect(onDown).toHaveBeenCalledTimes(1);
  });
});

describe("pickOption", () => {
  it("opens the select, hands over the options and presses the chosen one", async () => {
    const { trigger, state } = fakeSelect();
    const { choose, seen } = byText("東京都");
    expect(await pickOption(trigger, choose, false, now)).toBe(true);
    expect(state.value).toBe("13");
    expect(seen.options).toEqual([
      { value: "", text: "選択してください" },
      { value: "01", text: "北海道" },
      { value: "13", text: "東京都" },
      { value: "47", text: "沖縄県" },
    ]);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("uses the text as the value when the options carry no data-value", async () => {
    const { trigger, state } = fakeSelect({ dataValue: false });
    const { choose, seen } = byText("沖縄県");
    expect(await pickOption(trigger, choose, false, now)).toBe(true);
    expect(seen.options[3]).toEqual({ value: "沖縄県", text: "沖縄県" });
    expect(state.value).toBe("47");
  });

  it.each(["mousedown", "pointerdown", "click"] as const)(
    "opens a select that listens to %s",
    async (openOn) => {
      const { trigger, state } = fakeSelect({ openOn });
      expect(await pickOption(trigger, byText("北海道").choose, false, now)).toBe(true);
      expect(state.value).toBe("01");
      expect(state.opened).toBe(1);
    },
  );

  it("finds a listbox the trigger does not point at, as the one that appeared", async () => {
    document.body.innerHTML = '<ul role="listbox" id="other"><li role="option">別の欄</li></ul>';
    const { trigger, state } = fakeSelect({ controls: false });
    const { choose, seen } = byText("東京都");
    expect(await pickOption(trigger, choose, false, now)).toBe(true);
    expect(seen.options.map((o) => o.text)).not.toContain("別の欄");
    expect(state.value).toBe("13");
  });

  it("works when the listbox stays in the DOM after closing", async () => {
    const { trigger, state } = fakeSelect({ keep: true });
    expect(await pickOption(trigger, byText("東京都").choose, false, now)).toBe(true);
    expect(await pickOption(trigger, byText("沖縄県").choose, true, now)).toBe(true);
    expect(state.value).toBe("47");
    expect(state.chosen).toBe(2);
  });

  it("works without aria-expanded, telling open from closed by the options", async () => {
    const { trigger, state } = fakeSelect({ expanded: false });
    expect(await pickOption(trigger, byText("東京都").choose, false, now)).toBe(true);
    expect(state.value).toBe("13");
    expect(state.chosen).toBe(1);
  });

  it("leaves a select that already has a value, and closes it again", async () => {
    const { trigger, state } = fakeSelect({ value: "01" });
    expect(await pickOption(trigger, () => "13", false, now)).toBe(false);
    expect(state.value).toBe("01");
    expect(state.chosen).toBe(0);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("tells what is chosen, which some selects only show once open", async () => {
    const taken = fakeSelect({ value: "01" });
    const choose = vi.fn(() => null);
    await pickOption(taken.trigger, choose, false, now);
    expect(choose).toHaveBeenCalledWith(expect.any(Array), "01");

    document.body.innerHTML = "";
    const empty = fakeSelect({ value: "" });
    const again = vi.fn(() => null);
    await pickOption(empty.trigger, again, false, now);
    expect(again).toHaveBeenCalledWith(expect.any(Array), null);
  });

  it("does not take the placeholder for a value", async () => {
    // MUI の displayEmpty。空の value の行が「選ばれている」。
    const { trigger, state } = fakeSelect({ value: "" });
    expect(await pickOption(trigger, byText("東京都").choose, false, now)).toBe(true);
    expect(state.value).toBe("13");
  });

  it("picks again over an existing value when told to overwrite", async () => {
    const { trigger, state } = fakeSelect({ value: "01" });
    expect(await pickOption(trigger, byText("沖縄県").choose, true, now)).toBe(true);
    expect(state.value).toBe("47");
  });

  it("does not press the option it wants when that one is already chosen", async () => {
    // もう一度押すと外れる部品がある。同じ県へ住所を替えたときに、欄を空にしない。
    const { trigger, state } = fakeSelect({ value: "13", toggle: true });
    expect(await pickOption(trigger, byText("東京都").choose, true, now)).toBe(true);
    expect(state.value).toBe("13");
    expect(state.chosen).toBe(0);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes without choosing when there is nothing to choose", async () => {
    const { trigger, state } = fakeSelect();
    expect(await pickOption(trigger, () => null, false, now)).toBe(false);
    expect(await pickOption(trigger, () => "99", false, now)).toBe(false);
    expect(state.chosen).toBe(0);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it("gives up on a trigger that opens nothing", async () => {
    document.body.innerHTML = '<button aria-haspopup="listbox" aria-expanded="false">x</button>';
    const choose = vi.fn(() => "x");
    const trigger = document.querySelector("button") as HTMLElement;
    expect(await pickOption(trigger, choose, false, now)).toBe(false);
    expect(choose).not.toHaveBeenCalled();
  });

  it("presses once more when the first press is thrown away (Radix)", async () => {
    const { trigger, state } = fakeSelect({
      openOn: "pointerdown",
      chooseOn: "pointerup",
      swallow: true,
    });
    expect(await pickOption(trigger, byText("東京都").choose, false, now)).toBe(true);
    expect(state.value).toBe("13");
    expect(state.chosen).toBe(1);
  });

  it("presses only once when the first press works", async () => {
    const { trigger, state } = fakeSelect({ openOn: "pointerdown", chooseOn: "pointerup" });
    expect(await pickOption(trigger, byText("東京都").choose, false, now)).toBe(true);
    expect(state.chosen).toBe(1);
  });

  it("skips disabled options", async () => {
    const { trigger } = fakeSelect();
    trigger.addEventListener("mousedown", () => {
      document.querySelectorAll('[role="option"]')[1]?.setAttribute("aria-disabled", "true");
    });
    const { choose, seen } = byText("東京都");
    await pickOption(trigger, choose, false, now);
    expect(seen.options.map((o) => o.text)).toEqual(["選択してください", "東京都", "沖縄県"]);
  });
});

/**
 * 仮想リストの真似。見えている位置の近くの行しか DOM に置かない。
 *
 * jsdom はレイアウトを持たないので、大きさとスクロール位置は自前で持つ。
 * 1 行 10px、窓は 50px（5 行）、前後に `buffer` 行だけ余分に描く。
 *
 * @param o 作り方
 * @returns 引き金と、今の値
 */
function fakeVirtual(o: {
  count: number;
  buffer?: number;
  setsize?: boolean;
  startAt?: number;
  antd?: boolean;
  /** 実物と同じく、スクロールのあとで遅れて描き直すか */
  lazy?: boolean;
  /** 開いてから何回目のタイマーで、部品が開いたときの位置へ送り直すか（Vuetify）。0 なら送り直さない */
  snapBack?: number;
  /** 開いた瞬間だけ描く行数（Vuetify は窓の高さを測る前に多めに描く）。0 なら普段どおり */
  wide?: number;
}) {
  const {
    count,
    buffer = 1,
    setsize = false,
    startAt = 0,
    antd = false,
    lazy = false,
    snapBack = 0,
    wide = 0,
  } = o;
  const state = { value: "", top: startAt, wide: false };
  const items = Array.from({ length: count }, (_, i) => String(1950 + i));
  const trigger = document.createElement("input");
  trigger.readOnly = true;
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-expanded", "false");
  document.body.append(trigger);

  const dropdown = document.createElement("div");
  const scroller = document.createElement("div");
  const listbox = document.createElement("div");
  listbox.setAttribute("role", "listbox");
  listbox.id = "vl";
  scroller.style.overflowY = "auto";
  const rows = antd ? scroller : listbox;
  if (antd) {
    // Ant Design: listbox は読み上げ用の写しで、押せる行は別の入れ物に並ぶ。
    dropdown.className = "ant-select-dropdown";
    listbox.innerHTML = '<div role="option" aria-label="1950">1950</div>';
    dropdown.append(listbox, scroller);
  } else {
    scroller.append(listbox);
    dropdown.append(scroller);
  }

  const draw = (): void => {
    const first = Math.max(0, Math.floor(state.top / 10) - buffer);
    const last = state.wide
      ? Math.min(count - 1, first + wide - 1)
      : Math.min(count - 1, Math.floor(state.top / 10) + 4 + buffer);
    rows.replaceChildren(
      ...items.slice(first, last + 1).map((text, i) => {
        const row = document.createElement("div");
        if (antd) {
          row.className = "ant-select-item-option";
        } else {
          row.setAttribute("role", "option");
          row.setAttribute("aria-selected", String(state.value === text));
        }
        if (setsize) {
          row.setAttribute("aria-setsize", String(count));
          row.setAttribute("aria-posinset", String(first + i + 1));
        }
        row.textContent = text;
        row.addEventListener("click", () => {
          state.value = text;
          dropdown.remove();
          trigger.setAttribute("aria-expanded", "false");
        });
        return row;
      }),
    );
  };
  Object.defineProperty(scroller, "clientHeight", { get: () => 50 });
  Object.defineProperty(scroller, "scrollHeight", { get: () => count * 10 });
  Object.defineProperty(scroller, "scrollTop", {
    get: () => state.top,
    set: (v: number) => {
      state.top = Math.max(0, Math.min(v, count * 10 - 50));
      state.wide = false;
      if (lazy) {
        setTimeout(draw, 0);
      } else {
        draw();
      }
    },
  });
  trigger.addEventListener("mousedown", () => {
    state.top = startAt;
    state.wide = wide > 0;
    draw();
    // 開いたあとで、選ばれている行の位置へ送り直す。こちらが先に動かしていても戻される。
    const snap = (left: number): void => {
      if (left === 0) {
        state.top = startAt;
        draw();
      } else {
        setTimeout(() => snap(left - 1), 0);
      }
    };
    if (snapBack > 0) {
      snap(snapBack);
    }
    document.body.append(dropdown);
    trigger.setAttribute("aria-controls", "vl");
    trigger.setAttribute("aria-expanded", "true");
  });
  return { trigger, state, items };
}

describe("pickOption / lists that only draw the rows in view", () => {
  it("reads every row by scrolling, in order, and scrolls back to press one", async () => {
    const { trigger, state, items } = fakeVirtual({ count: 61 });
    const { choose, seen } = byText("2001");
    expect(await pickOption(trigger, choose, false, now)).toBe(true);
    expect(seen.options.map((o) => o.text)).toEqual(items);
    expect(state.value).toBe("2001");
  });

  it("stops at the bottom when aria-setsize says the top and the bottom make the whole", async () => {
    // 上の 48 行と下の 48 行で全部。総数が揃えば、上から読み直さない。
    const { trigger, state, items } = fakeVirtual({ count: 61, buffer: 43, setsize: true });
    const { choose, seen } = byText("2010");
    expect(await pickOption(trigger, choose, false, now)).toBe(true);
    expect(seen.options.map((o) => o.text)).toEqual(items);
    expect(state.value).toBe("2010");
  });

  it("reads from the top even when the list opens scrolled to the bottom", async () => {
    // 選ばれている行が見える位置で開く。沖縄県が選ばれていれば、開いた時点でいちばん下。
    const { trigger, state, items } = fakeVirtual({ count: 61, setsize: true, startAt: 560 });
    const { choose, seen } = byText("1950");
    expect(await pickOption(trigger, choose, true, now)).toBe(true);
    expect(seen.options.map((o) => o.text)).toEqual(items);
    expect(state.value).toBe("1950");
  });

  it.each(["1950", "1952", "1980", "2010"])(
    "presses %s when the rows are redrawn a moment after the scroll",
    async (text) => {
      // 実物の仮想リストは、scroll イベントを受けてから描き直す。読み終えて元の位置へ
      // 戻した直後は、まだ最後に読んだ位置の行が出ている。
      const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
      const { trigger, state, items } = fakeVirtual({ count: 61, lazy: true });
      const { choose, seen } = byText(text);
      expect(await pickOption(trigger, choose, false, tick)).toBe(true);
      expect(seen.options.map((o) => o.text)).toEqual(items);
      expect(state.value).toBe(text);
    },
  );

  it.each([
    ["without aria-setsize", false, 1],
    ["with aria-setsize", true, 1],
  ])(
    "waits for a list that scrolls itself to the chosen row after opening (%s)",
    async (_title, setsize, snapBack) => {
      // Vuetify は開いた次のフレームで、選ばれている行まで送る。その前に読み始めると、
      // こちらが先頭へ送っても戻されて、末尾の数行だけを全部だと思ってしまう。
      const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
      const { trigger, state, items } = fakeVirtual({
        count: 61,
        lazy: true,
        startAt: 560,
        setsize,
        snapBack,
      });
      const { choose, seen } = byText("1950");
      expect(await pickOption(trigger, choose, true, tick)).toBe(true);
      expect(seen.options.map((o) => o.text)).toEqual(items);
      expect(state.value).toBe("1950");
    },
  );

  it.each(["1951", "1973", "1997", "1998", "2010"])(
    "finds %s again after a list drew more rows on opening than it does later",
    async (text) => {
      // Vuetify は開いた瞬間に 48 行を描き、一度スクロールすると窓の近くの数行だけになる。
      // 最初に見えていた 1973 は、同じ位置へ戻っても、もう出てこない。
      const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
      const { trigger, state, items } = fakeVirtual({
        count: 61,
        lazy: true,
        setsize: true,
        wide: 48,
      });
      const { choose, seen } = byText(text);
      expect(await pickOption(trigger, choose, false, tick)).toBe(true);
      expect(seen.options.map((o) => o.text)).toEqual(items);
      expect(state.value).toBe(text);
    },
  );

  it("reads the rows of Ant Design, not the two copies in its listbox", async () => {
    const { trigger, state, items } = fakeVirtual({ count: 61, antd: true });
    const { choose, seen } = byText("1988");
    expect(await pickOption(trigger, choose, false, now)).toBe(true);
    expect(seen.options.map((o) => o.text)).toEqual(items);
    expect(state.value).toBe("1988");
  });
});
