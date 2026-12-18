import { describe, expect, it } from "vitest";

import {
  getTimeZoneDisplay,
  getTimeZoneGroups,
  isValidTimeZone,
  timeZoneOffsetLabel,
} from "./timezones";

describe("App 通知时区选项", () => {
  it("提供常用出海时区且选项不重复", () => {
    const groups = getTimeZoneGroups("Asia/Shanghai");
    const values = groups.flatMap((group) =>
      group.options.map((option) => option.value),
    );

    expect(values).toContain("Asia/Shanghai");
    expect(values).toContain("America/Los_Angeles");
    expect(values).toContain("Europe/Paris");
    expect(values).toContain("Etc/UTC");
    expect(new Set(values).size).toBe(values.length);
    expect(values.every(isValidTimeZone)).toBe(true);
  });

  it("保留历史时区并生成可读显示", () => {
    const groups = getTimeZoneGroups("Europe/Kyiv");
    expect(groups[0].label).toBe("当前设置");
    expect(groups[0].options[0].value).toBe("Europe/Kyiv");
    expect(
      timeZoneOffsetLabel("Asia/Shanghai", new Date("2026-01-15T00:00:00Z")),
    ).toBe("UTC+8");
    expect(getTimeZoneDisplay("Asia/Shanghai").label).toBe("上海");
  });

});
