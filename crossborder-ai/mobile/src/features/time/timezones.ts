export interface TimeZoneOption {
  value: string;
  label: string;
  offset: string;
}

export interface TimeZoneGroup {
  label: string;
  options: TimeZoneOption[];
}

interface TimeZoneSeedOption {
  value: string;
  label: string;
}

interface TimeZoneSeedGroup {
  label: string;
  options: TimeZoneSeedOption[];
}

/**
 * 与 Web 通知设置保持同一组常用出海时区，避免两端选项不一致。
 */
const TIME_ZONE_SEEDS: TimeZoneSeedGroup[] = [
  {
    label: "常用",
    options: [
      { value: "Asia/Shanghai", label: "上海" },
      { value: "Asia/Hong_Kong", label: "香港" },
      { value: "Asia/Tokyo", label: "东京" },
      { value: "Asia/Singapore", label: "新加坡" },
      { value: "Asia/Dubai", label: "迪拜" },
      { value: "Europe/London", label: "伦敦" },
      { value: "Europe/Paris", label: "巴黎" },
      { value: "Europe/Berlin", label: "柏林" },
      { value: "America/New_York", label: "纽约" },
      { value: "America/Los_Angeles", label: "洛杉矶" },
      { value: "America/Toronto", label: "多伦多" },
      { value: "Australia/Sydney", label: "悉尼" },
      { value: "America/Sao_Paulo", label: "圣保罗" },
    ],
  },
  {
    label: "亚洲与大洋洲",
    options: [
      { value: "Asia/Taipei", label: "台北" },
      { value: "Asia/Seoul", label: "首尔" },
      { value: "Asia/Kuala_Lumpur", label: "吉隆坡" },
      { value: "Asia/Bangkok", label: "曼谷" },
      { value: "Asia/Ho_Chi_Minh", label: "胡志明市" },
      { value: "Asia/Jakarta", label: "雅加达" },
      { value: "Asia/Manila", label: "马尼拉" },
      { value: "Asia/Kolkata", label: "孟买" },
      { value: "Asia/Karachi", label: "卡拉奇" },
      { value: "Asia/Dhaka", label: "达卡" },
      { value: "Asia/Riyadh", label: "利雅得" },
      { value: "Asia/Jerusalem", label: "特拉维夫" },
      { value: "Australia/Melbourne", label: "墨尔本" },
      { value: "Australia/Brisbane", label: "布里斯班" },
      { value: "Australia/Perth", label: "珀斯" },
      { value: "Pacific/Auckland", label: "奥克兰" },
    ],
  },
  {
    label: "欧洲与中东",
    options: [
      { value: "Europe/Dublin", label: "都柏林" },
      { value: "Europe/Lisbon", label: "里斯本" },
      { value: "Europe/Madrid", label: "马德里" },
      { value: "Europe/Rome", label: "罗马" },
      { value: "Europe/Amsterdam", label: "阿姆斯特丹" },
      { value: "Europe/Brussels", label: "布鲁塞尔" },
      { value: "Europe/Zurich", label: "苏黎世" },
      { value: "Europe/Vienna", label: "维也纳" },
      { value: "Europe/Stockholm", label: "斯德哥尔摩" },
      { value: "Europe/Oslo", label: "奥斯陆" },
      { value: "Europe/Copenhagen", label: "哥本哈根" },
      { value: "Europe/Helsinki", label: "赫尔辛基" },
      { value: "Europe/Warsaw", label: "华沙" },
      { value: "Europe/Prague", label: "布拉格" },
      { value: "Europe/Athens", label: "雅典" },
      { value: "Europe/Istanbul", label: "伊斯坦布尔" },
      { value: "Europe/Moscow", label: "莫斯科" },
    ],
  },
  {
    label: "美洲",
    options: [
      { value: "America/Denver", label: "丹佛" },
      { value: "America/Phoenix", label: "菲尼克斯" },
      { value: "America/Anchorage", label: "安克雷奇" },
      { value: "Pacific/Honolulu", label: "檀香山" },
      { value: "America/Vancouver", label: "温哥华" },
      { value: "America/Mexico_City", label: "墨西哥城" },
      { value: "America/Bogota", label: "波哥大" },
      { value: "America/Lima", label: "利马" },
      { value: "America/Santiago", label: "圣地亚哥" },
      { value: "America/Argentina/Buenos_Aires", label: "布宜诺斯艾利斯" },
    ],
  },
  {
    label: "非洲与标准时间",
    options: [
      { value: "Africa/Cairo", label: "开罗" },
      { value: "Africa/Johannesburg", label: "约翰内斯堡" },
      { value: "Africa/Lagos", label: "拉各斯" },
      { value: "Africa/Nairobi", label: "内罗毕" },
      { value: "Etc/UTC", label: "协调世界时" },
    ],
  },
];

export function isValidTimeZone(value: string): boolean {
  const candidate = value.trim();
  if (!candidate) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate }).format();
    return true;
  } catch {
    return false;
  }
}

export function timeZoneOffsetLabel(
  value: string,
  date: Date = new Date(),
): string {
  const candidate = value.trim();
  if (!isValidTimeZone(candidate)) return "";
  try {
    const offset = new Intl.DateTimeFormat("en-US", {
      timeZone: candidate,
      timeZoneName: "shortOffset",
    })
      .formatToParts(date)
      .find((part) => part.type === "timeZoneName")?.value;

    if (!offset || offset === "GMT" || offset === "UTC") return "UTC+0";
    return offset.replace(/^(GMT|UTC)/, "UTC");
  } catch {
    return "";
  }
}

function findSeedOption(value: string): TimeZoneSeedOption | undefined {
  for (const group of TIME_ZONE_SEEDS) {
    const option = group.options.find((item) => item.value === value);
    if (option) return option;
  }
  return undefined;
}

export function getTimeZoneDisplay(
  value: string,
  date: Date = new Date(),
): Pick<TimeZoneOption, "value" | "label" | "offset"> {
  const candidate = value.trim();
  if (!candidate) {
    return { value: "", label: "请选择时区", offset: "" };
  }
  const known = findSeedOption(candidate);
  return {
    value: candidate,
    label: known?.label ?? candidate,
    offset: timeZoneOffsetLabel(candidate, date),
  };
}

export function getTimeZoneGroups(
  currentValue: string,
  date: Date = new Date(),
): TimeZoneGroup[] {
  const current = currentValue.trim();
  const isKnown = current ? Boolean(findSeedOption(current)) : false;
  const groups: TimeZoneSeedGroup[] =
    current && !isKnown
      ? [
          {
            label: "当前设置",
            options: [
              {
                value: current,
                label: isValidTimeZone(current)
                  ? current
                  : `${current}（请重新选择）`,
              },
            ],
          },
          ...TIME_ZONE_SEEDS,
        ]
      : !current
        ? [
            {
              label: "当前设置",
              options: [{ value: "", label: "请选择时区" }],
            },
            ...TIME_ZONE_SEEDS,
          ]
        : TIME_ZONE_SEEDS;

  return groups.map((group) => ({
    label: group.label,
    options: group.options.map((option) => ({
      ...option,
      offset: option.value ? timeZoneOffsetLabel(option.value, date) : "",
    })),
  }));
}
