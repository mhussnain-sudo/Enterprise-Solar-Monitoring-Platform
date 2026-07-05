"use client";

import React, { useEffect, useMemo, useState, useCallback, useRef } from "react";
import axios from "axios";
import moment from "moment";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import Select, { components } from "react-select";
import config from "@/config";
import { FaCalendarAlt, FaFilePdf, FaFileExcel, FaImage } from "react-icons/fa";

/** --- Layout constants --- */
// const COL_W = 300;               // width (px) for each frozen column
const DATE_COL_W = 150; // width (px) for each date column
const HDR1_H = 44; // height (px) of first header row (titles)
const HDR2_H = 44; // height (px) of second header row (filters)
const HDR_BG = "linear-gradient(90deg,#0461A9,#045A9E)";
const CELL_MIN_W = 120;

const COL_WIDTHS = {
  Plant: 390,
  Inverter: 270,
  MPPT: 140,
  String: 140,
};

/** Special value for the "All" option in any multiselect */
const ALL_VALUE = "All";

/** --- Helpers --- */
const trimText = (text, limit = 20) => {
  if (!text) return "";
  return text.length > limit ? text.slice(0, limit) + ".." : text;
};

/** Vertical sticky (top) with explicit height to prevent jumping */
const stickyTopStyle = (rowIndex, z = 100) => {
  const top = rowIndex === 0 ? 0 : HDR1_H;
  const height = rowIndex === 0 ? HDR1_H : HDR2_H;
  return {
    position: "sticky",
    top,
    zIndex: z,
    background: HDR_BG,
    color: "#fff",
    overflow: "hidden",
    height,
    lineHeight: `${20}px`,
    boxSizing: "border-box",
    backgroundClip: "padding-box",
    padding: "0 5px",
  };
};

// Sum width of all frozen cols before index i
const getFrozenLeft = (i, cols) =>
  cols.slice(0, i).reduce((sum, col) => sum + (COL_WIDTHS[col] || 200), 0);

// Sticky (left) style for variable-width frozen cols
const stickyColStyle = (i, cols, { isHeader = false, z } = {}) => {
  const bg = isHeader ? HDR_BG : "#0D2D42";
  const color = isHeader ? "#fff" : undefined;
  return {
    position: "sticky",
    left: `${getFrozenLeft(i, cols)}px`,
    zIndex: typeof z === "number" ? z : isHeader ? 130 : 30,
    background: bg,
    color,
    overflow: "hidden",
    whiteSpace: "nowrap",
    backgroundClip: "padding-box",
    borderRight: "1px solid rgba(255,255,255,0.25)",
  };
};

/** Availability color rules */
const colorForAvailability = (val) => {
  if (
    val === null ||
    val === undefined ||
    (typeof val === "string" && val.trim().toLowerCase() === "Irradiance Unavailable")
  ) {
    return "#808080"; // gray
  }
  const num = typeof val === "number" ? val : parseFloat(String(val));
  if (Number.isNaN(num)) return "#808080"; // NaN -> gray

  // if (num === 100) return "#00FF00";
  // if (num >= 98 && num < 100) return "#0000FF";

  if (num >= 90 && num < 98) return "#efd600"; // yellow
  if (num >= 80 && num < 90) return "#FFA500"; // orange
  if (num <= 80) return "#ffa1a1ff"; // red
  return ""; // default/white
};

/** Frozen columns per level */
const getVisibleFrozenCols = (level) => {
  switch (level) {
    case "plant":
      return ["Plant"];
    case "inverter":
      return ["Plant", "Inverter"];
    case "mppt":
      return ["Plant", "Inverter", "MPPT"];
    case "string":
      return ["Plant", "Inverter", "MPPT", "String"];
    default:
      return ["Plant"];
  }
};

/** Compact value container for react-select (single-line summary) */
const CompactValueContainer = (props) => {
  const values = props.getValue?.() || [];
  const count = values.length;

  // Determine the display text and counter
  let displayText = "All";
  let counter = null;

  if (count === 1) {
    displayText = values[0].label;
  } else if (count > 1) {
    displayText = values[0].label;
    counter = `+${count - 1}`;
  }

  const title = values.map((v) => v.label).join(", ");

  return (
    <components.ValueContainer {...props}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          gap: "4px",
          minWidth: 0,
        }}
        title={title}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flex: counter ? "0 1 auto" : "1 1 auto",
            minWidth: 0,
            color: "white",
          }}
        >
          {displayText}
        </span>
        {counter && (
          <span
            style={{
              flexShrink: 0,
              fontWeight: "600",
              color: "#FFFFFF",
            }}
          >
            {counter}
          </span>
        )}
      </div>
      {props.children?.filter?.((child) => child && child.key === "input")}
    </components.ValueContainer>
  );
};

/** Checkbox option that reflects "All" selection state */
const CheckboxOption = (props) => {
  const { label, data, innerRef, innerProps, selectProps } = props;
  const isAll = data.value === ALL_VALUE;

  const selectedValues = (selectProps.value || []).map((v) => v.value);
  const allNonAllOptions = (selectProps.options || []).filter(
    (o) => o.value !== ALL_VALUE
  );

  // Check if "All" is selected, i.e., all other options are selected
  const allSelected =
    allNonAllOptions.length > 0 &&
    allNonAllOptions.every((o) => selectedValues.includes(o.value));

  // Handle "All" checkbox state based on whether all items are selected or not
  const checked = isAll
    ? allSelected || selectedValues.includes(ALL_VALUE) // ✅ All looks checked if ALL_VALUE is actually selected or all items are selected
    : selectedValues.includes(data.value);

  return (
    <components.Option {...props} innerRef={innerRef} innerProps={innerProps}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={label}
      >
        <input type="checkbox" checked={checked} readOnly />
        <span>{label}</span>
      </div>
    </components.Option>
  );
};

/** Generic handler to apply ALL behavior for any multiselect */
const computeMultiWithAll = (newValue, actionMeta, options) => {
  const allOpt = options.find((o) => o.value === ALL_VALUE);
  const nonAllOpts = options.filter((o) => o.value !== ALL_VALUE);
  const newVals = newValue || []; // newly selected values

  if (actionMeta?.option?.value === ALL_VALUE) {
    // If "All" is selected, make all other options selected
    const isAllCurrentlySelected = newVals.some((v) => v.value === ALL_VALUE);
    return isAllCurrentlySelected ? options : []; // If "All" is selected, return all options
  }

  // Handle normal multi-select behavior when "All" is deselected
  const selectedNonAll = newVals.filter((v) => v.value !== ALL_VALUE);

  // If all non-"All" options are selected, add the "All" option
  const areAllNonAllSelected =
    nonAllOpts.length > 0 &&
    nonAllOpts.every((o) => selectedNonAll.some((v) => v.value === o.value));

  return areAllNonAllSelected ? [allOpt, ...selectedNonAll] : selectedNonAll;
};

const AvailabilityTable = () => {
  const baseUrl = config.BASE_URL;
  const apiUrl = config.API_URL;

  /** --- Top controls state --- */
  const [plantOptions, setPlantOptions] = useState([
    { label: "All", value: ALL_VALUE },
  ]);
  const [selectedPlants, setSelectedPlants] = useState([]);
  const [selectedTariff] = useState("THD_Irradiance");
  const [selectedLevel, setSelectedLevel] = useState("Plant");
  const [selectedFormula, setSelectedFormula] = useState(
    "Time-based Availability"
  );
  const [dateRange, setDateRange] = useState([
    moment().subtract(7, "days").toDate(),
    moment().subtract(1, "days").toDate(),
  ]);
  const [tariffValue1, setTariffValue1] = useState("50"); // Irradiance threshold
  const [tariffValue2, setTariffValue2] = useState("0.00"); // Energy threshold

  /** --- Applied (Generate) state --- */
  const [appliedLevel, setAppliedLevel] = useState("plant");
  const [appliedFormula, setAppliedFormula] = useState("A");

  /** --- Table state --- */
  const [data, setData] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [uniqueValues, setUniqueValues] = useState({});
  const [filters, setFilters] = useState({});
  const [loading, setLoading] = useState(false);

  /** Only one dropdown (react-select or native) open at a time */
  const [openDropdownId, setOpenDropdownId] = useState(null);
  const openMenu = useCallback((id) => setOpenDropdownId(id), []);
  const closeMenu = useCallback((id) => {
    setOpenDropdownId((curr) => (curr === id ? null : curr));
  }, []);
  const isMenuOpen = useCallback(
    (id) => openDropdownId === id,
    [openDropdownId]
  );
  const closeAllMenusNow = useCallback(() => setOpenDropdownId(null), []);
  // Close any open react-select when the cursor stays outside a select/menu for a short moment
  useEffect(() => {
    let closeTimer = null;

    const isInsideAnySelect = (el) => {
      if (!el || !el.closest) return false;
      return !!(el.closest(".rs__control") || el.closest(".rs__menu"));
    };

    const onPointerMove = (e) => {
      const inside = isInsideAnySelect(e.target);
      if (inside) {
        if (closeTimer) {
          clearTimeout(closeTimer);
          closeTimer = null;
        }
        return;
      }
      if (!closeTimer) {
        closeTimer = setTimeout(() => {
          setOpenDropdownId(null);
          closeTimer = null;
        }, 200); // 200ms grace so you can move into the menu and click
      }
    };

    document.addEventListener("pointermove", onPointerMove, true);
    return () => {
      if (closeTimer) clearTimeout(closeTimer);
      document.removeEventListener("pointermove", onPointerMove, true);
    };
  }, []);

  // Horizontal scroll wrapper ref (header + body will share horizontal scroll)
  const hScrollRef = useRef(null);

  /** Close any open react-select when clicking anywhere outside any select */
  useEffect(() => {
    const onDocMouseDown = (e) => {
      const target = e.target;
      // If the click isn't inside any react-select control or menu, close.
      if (
        !(
          target.closest &&
          (target.closest(".rs__control") || target.closest(".rs__menu"))
        )
      ) {
        setOpenDropdownId(null);
      }
    };
    // Also close on any scroll within the page (useCapture: true to catch nested scrollables)
    // const onAnyScroll = () => setOpenDropdownId(null);

    // document.addEventListener("mousedown", onDocMouseDown);
    // document.addEventListener("scroll", onAnyScroll, true);
    // window.addEventListener("resize", onAnyScroll);

    // return () => {
    //   document.removeEventListener("mousedown", onDocMouseDown);
    //   document.removeEventListener("scroll", onAnyScroll, true);
    //   window.removeEventListener("resize", onAnyScroll);
    // };
  }, []);

  /** Fetch plants + default selection (All + everything checked) */
  useEffect(() => {
    const fetchPlants = async () => {
      try {
        const response = await fetch(`${baseUrl}plantname/allplantslist`);
        if (!response.ok) throw new Error("Failed to fetch plant list");
        const list = await response.json();
        const options = [
          { label: "All", value: ALL_VALUE },
          ...list.map((p) => ({ label: p, value: p })),
        ];
        setPlantOptions(options);
        setSelectedPlants(options);

        // ✅ First-load fetch yahin se kara dein
        await fetchData({
          selectedPlantsOverride: options, // options state ka wait nahi, direct pass
        });
      } catch (error) {
        console.error("Error fetching plant list:", error);
      }
    };
    fetchPlants();
  }, [baseUrl]);

  /** Initial load */
  // useEffect(() => {
  //   fetchData();
  //   // eslint-disable-next-line react-hooks/exhaustive-deps
  // }, []);

  const formatDate = (d) => moment(d).format("DD MMM YYYY");

  /** Top Plant Select change with ALL behavior */
  const onChangePlants = (newValue, actionMeta) => {
    const next = computeMultiWithAll(newValue, actionMeta, plantOptions);
    setSelectedPlants(next);
  };

  /** Table Filter Select - no "All" logic for any frozen column */
  const onChangeTableFilter = (field, options) => (newValue, actionMeta) => {
    // For all frozen columns (Plant, Inverter, MPPT, String), just store selected values directly
    const next = newValue || [];

    // Store the new filter values in the state
    setFilters((prev) => ({
      ...prev,
      [field]: next.map((x) => x.value),
    }));
  };

  /** Fetch data */
  const fetchData = async () => {
    setLoading(true);
    try {
      const [from, to] = dateRange;

      const selectedValues = selectedPlants.map((p) => p.value);
      const allSelected = selectedValues.includes(ALL_VALUE);
      const justPlants = selectedValues.filter((v) => v !== ALL_VALUE);

      const plant_name =
        allSelected || justPlants.length === 0
          ? "all"
          : justPlants.map((p) => p.replace(/\s+/g, "_")).join(",");

      const level = (selectedLevel || "Plant").toLowerCase();
      const formula = selectedFormula === "Time-based Availability" ? "A" : "B";

      setAppliedLevel(level);
      setAppliedFormula(formula);

      const payload = {
        level,
        start_date: moment(from).format("YYYY-MM-DD"),
        end_date: moment(to || from).format("YYYY-MM-DD"),
        plant_name,
        inverter_sn: "all",
        mppt_id: "all",
        string_id: "all",
        formula,
        irradiance_threshold: tariffValue1,
        power_threshold: tariffValue2,
      };

      const resp = await axios.post(`${apiUrl}availability`, payload);
      const rows = resp.data?.data || [];

      // Dates
      const allDates = Array.from(new Set(rows.map((r) => r.Date)));
      allDates.sort((a, b) => +new Date(a) - +new Date(b));
      setHeaders(allDates);

      // Identity mapping per level
      const idFromRow = (r) => {
        if (level === "mppt") {
          return {
            inverter: r.sn ?? r.Inverter ?? "-",
            mppt: r.mpptId ?? r.MPPT ?? "-",
            stringName: "-",
            plant: (r.Plant ?? "-").replaceAll("_", " "),
          };
        } else if (level === "inverter") {
          return {
            inverter: r.sn ?? r.Inverter ?? "-",
            mppt: "-",
            stringName: "-",
            plant: (r.Plant ?? "-").replaceAll("_", " "),
          };
        } else if (level === "string") {
          return {
            inverter: r.sn ?? r.Inverter ?? "-",
            mppt: r.MPPT ?? r.mpptId ?? "-",
            stringName: r.Strings ?? r.String ?? "-",
            plant: (r.Plant ?? "-").replaceAll("_", " "),
          };
        }
        return {
          inverter: "-",
          mppt: "-",
          stringName: "-",
          plant: (r.Plant ?? "-").replaceAll("_", " "),
        };
      };

      // Group rows by identity key
      const grouped = new Map();
      rows.forEach((r) => {
        const ids = idFromRow(r);
        const key = `${ids.plant}|${ids.inverter}|${ids.mppt}|${ids.stringName}`;
        if (!grouped.has(key)) {
          grouped.set(key, { ids, dates: {} });
        }
        const g = grouped.get(key);
        if (!g.dates[r.Date]) g.dates[r.Date] = [];
        g.dates[r.Date].push(r);
      });

      // Build formatted rows
      const formatted = [];
      grouped.forEach((g, key) => {
        const values = allDates.map((d) => {
          const rr = (g.dates[d] && g.dates[d][0]) || undefined;
          const avail = rr ? rr.Availability : "Irradiance Unavailable";
          return {
            date: d,
            availability: avail,
            color: colorForAvailability(avail),
          };
        });
        formatted.push({
          Key: key,
          Plant: g.ids.plant,
          Inverter: g.ids.inverter,
          MPPT: g.ids.mppt,
          String: g.ids.stringName,
          values,
        });
      });

      // Sort rows for stability
      formatted.sort(
        (a, b) =>
          a.Plant.localeCompare(b.Plant) ||
          a.Inverter.localeCompare(b.Inverter) ||
          a.MPPT.localeCompare(b.MPPT) ||
          a.String.localeCompare(b.String)
      );

      setData(formatted);

      // Build unique values for table filters (frozen columns)
      const uniq = (arr) => Array.from(new Set(arr.filter(Boolean)));
      const nextUnique = {
        Plant: uniq(formatted.map((r) => r.Plant)),
        Inverter: uniq(formatted.map((r) => r.Inverter)),
        MPPT: uniq(formatted.map((r) => r.MPPT)),
        String: uniq(formatted.map((r) => r.String)),
      };
      setUniqueValues(nextUnique);

      // Reset filters: all frozen columns start with empty selection (shows all data)
      setFilters((prev) => {
        const nf = { ...prev };
        ["Plant", "Inverter", "MPPT", "String"].forEach((f) => {
          // All frozen columns start with no selection (empty array = show all)
          nf[f] = []; // Empty array = no checkboxes selected, shows all data
        });
        allDates.forEach((d) => (nf[d] = ""));
        return nf;
      });
    } catch (err) {
      console.error("Error fetching availability:", err);
      setData([]);
      setHeaders([]);
      setUniqueValues({});
      setFilters({});
    } finally {
      setLoading(false);
    }
  };

  // Visible frozen columns depend on applied level
  const visibleFrozenCols = getVisibleFrozenCols(appliedLevel);

  /** Filtering logic (All condition respected: empty array = All) */
  const filteredData = useMemo(() => {
    if (!data.length) return [];
    return data.filter((row) => {
      const passesFrozenCols = visibleFrozenCols.every((field) => {
        const flt = filters[field];
        // For all frozen columns: empty array = show all, otherwise filter by selected values
        if (!flt || flt.length === 0) return true; // No selection = show all
        return flt.includes(row[field]);
      });

      const passesDates = headers.every((date) => {
        const filter = filters[date];
        if (!filter) return true;
        if (String(filter).startsWith("color:")) {
          const hex = String(filter).split(":")[1];
          const cell = row.values.find((v) => v.date === date);
          return cell ? cell.color.toLowerCase() === hex.toLowerCase() : false;
        }
        return true;
      });

      return passesFrozenCols && passesDates;
    });
  }, [data, filters, headers, visibleFrozenCols]);

  /** Table filter options - no "All" option for any frozen column */
  const buildFilterOptions = (field) => {
    const base = uniqueValues[field] || [];
    // Don't include "All" option for any frozen column (Plant, Inverter, MPPT, String)
    return base.map((x) => ({ label: x, value: x }));
  };

  /** Export */
  const exportToExcel = async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Availability");

    sheet.addRow(["Selected Filters"]).font = { bold: true, size: 14 };
    sheet.addRow([]);

    sheet.addRow(["Tariff:", selectedTariff]);
    sheet.addRow([
      "Plant(s):",
      (() => {
        const values = selectedPlants.map((p) => p.value);
        const allSelected = values.includes(ALL_VALUE);
        const justPlants = selectedPlants
          .filter((p) => p.value !== ALL_VALUE)
          .map((p) => p.label);
        return allSelected ? "All Plants" : justPlants.join(", ") || "None";
      })(),
    ]);
    sheet.addRow(["Level:", selectedLevel]);
    sheet.addRow(["Formula:", selectedFormula]);
    sheet.addRow([
      "Date Range:",
      `${moment(dateRange[0]).format("DD MMM YYYY")} - ${moment(
        dateRange[1] || dateRange[0]
      ).format("DD MMM YYYY")}`,
    ]);

    sheet.addRow([]);

    sheet.addRow([
      ...visibleFrozenCols,
      ...headers.map((h) => moment(h).format("DD MMM YYYY")),
    ]);

    const toARGB = (c) => {
      if (!c) return null;
      const s = String(c).trim().toLowerCase();
      // CSS named colors used in this project
      const named = {
        red: "FF0000", orange: "FFA500", yellow: "EFD600",
        grey: "808080", gray: "808080", white: "FFFFFF",
      };
      if (named[s]) return "FF" + named[s];

      if (s.startsWith("#")) {
        const hex = s.slice(1);
        if (hex.length === 3) {
          const rr = hex[0] + hex[0];
          const gg = hex[1] + hex[1];
          const bb = hex[2] + hex[2];
          return "FF" + (rr + gg + bb).toUpperCase();
        }
        if (hex.length === 6) return "FF" + hex.toUpperCase();
        if (hex.length === 8) {
          // RRGGBBAA → AARRGGBB (ExcelJS uses ARGB order)
          const rrggbb = hex.slice(0, 6).toUpperCase();
          const aa = hex.slice(6, 8).toUpperCase();
          return aa + rrggbb;
        }
      }
      return null;
    };

    filteredData.forEach((row) => {
      const excelRow = sheet.addRow([
        ...visibleFrozenCols.map((c) => row[c]),
        ...row.values.map((v) =>
          typeof v.availability === "number"
            ? v.availability
            : v.availability || ""
        ),
      ]);

      row.values.forEach((v, idx) => {
        const cell = excelRow.getCell(visibleFrozenCols.length + 1 + idx);
        const argb = toARGB(v.color);
        if (argb) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
          cell.border = {
            top: { style: "thin" },
            left: { style: "thin" },
            bottom: { style: "thin" },
            right: { style: "thin" },
          };
        }
        if (
          typeof v.availability === "number" &&
          !Number.isNaN(v.availability)
        ) {
          cell.numFmt = "0.00";
        }
      });
    });

    sheet.columns = [
      ...visibleFrozenCols.map(() => ({ width: 18 })),
      ...headers.map(() => ({ width: 14 })),
    ];

    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(
      new Blob([buffer]),
      `Availability_${moment().format("YYYYMMDD_HHmmss")}.xlsx`
    );
  };

  /** Convenience helpers to enforce one-open-at-a-time for any Select */
  const selectMenuProps = (id) => ({
    menuIsOpen: isMenuOpen(id),
    onMenuOpen: () => openMenu(id),
    onMenuClose: () => closeMenu(id),
    // Prefix ensures consistent class names for click-outside detection
    classNamePrefix: "rs",
  });

  return (
    <div className="p-2">
      {/* Top controls */}
      <div className="flex justify-end space-x-4 mb-8 items-center">
        {/* Plant multiselect (with All) */}
        <div className="flex items-center space-x-2 z-50">
          <label className="mr-2">Plant:</label>
          <Select
            inputId="plant-select"
            isMulti
            value={selectedPlants}
            onChange={onChangePlants}
            options={plantOptions}
            components={{
              ValueContainer: CompactValueContainer,
              MultiValue: () => null,
              MultiValueRemove: () => null,
              MultiValueContainer: () => null,
              Option: CheckboxOption,
            }}
            closeMenuOnSelect={false}
            controlShouldRenderValue={false}
            hideSelectedOptions={false}
            className="w-[250px] text-[14px] z-50"
            menuPortalTarget={
              typeof window !== "undefined" ? document.body : null
            }
            styles={{
              control: (styles) => ({
                ...styles,
                backgroundColor: "#0D2D42",
                border: "none",
                color: "white",
                minHeight: 32,
                height: 32,
              }),
              valueContainer: (s) => ({
                ...s,
                paddingTop: 2,
                paddingBottom: 2,
              }),
              indicatorsContainer: (s) => ({ ...s, height: 32 }),
              placeholder: (s) => ({ ...s, color: "rgba(255,255,255,0.7)" }),
              menuPortal: (base) => ({ ...base, zIndex: 9999 }),
              menu: (styles) => ({
                ...styles,
                backgroundColor: "#0D2D42",
                borderRadius: 4,
                color: "white",
                zIndex: 9999,
                maxHeight: "300px",
                overflowY: "auto",
              }),
              option: (s, { isSelected, isFocused }) => ({
                ...s,
                backgroundColor: isSelected
                  ? "#0461A9"
                  : isFocused
                    ? "#1E88E5"
                    : "#0D2D42",
                color: "white",
              }),
            }}
            {...selectMenuProps("plant")}
          />
        </div>

        {/* THD thresholds with units */}
        <div className="flex items-center space-x-2">
          <label className="mr-2">THD Irradiance (W/m²):</label>
          <input
            type="number"
            value={tariffValue1}
            onChange={(e) => setTariffValue1(e.target.value)}
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[100px] text-[14px]"
            onFocus={closeAllMenusNow}
          />
        </div>
        <div className="flex items-center space-x-2">
          <label className="mr-2">THD Energy (kWh):</label>
          <input
            type="number"
            value={tariffValue2}
            onChange={(e) => setTariffValue2(e.target.value)}
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[100px] text-[14px]"
            onFocus={closeAllMenusNow}
          />
        </div>

        {/* Level */}
        <div className="flex items-center space-x-2">
          <label className="mr-2">Level:</label>
          <select
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[100px] text-[14px]"
            value={selectedLevel}
            onChange={(e) => setSelectedLevel(e.target.value)}
            onFocus={closeAllMenusNow}
          >
            <option value="Plant">Plant</option>
            <option value="Inverter">Inverter</option>
            <option value="MPPT">MPPT</option>
            <option value="String">String</option>
          </select>
        </div>

        {/* Formula */}
        <div className="flex items-center space-x-2">
          <label className="mr-2">Formula:</label>
          <select
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
            value={selectedFormula}
            onChange={(e) => setSelectedFormula(e.target.value)}
            onFocus={closeAllMenusNow}
          >
            <option value="Time-based Availability">
              Time-based Availability
            </option>
            <option value="Irradiance-weighted Availability">
              Irradiance-weighted Availability
            </option>
          </select>
        </div>

        {/* Date Range */}
        <div className="text-[14px] relative inline-flex min-w-[180px] z-9999">
          <DatePicker
            selected={dateRange[0]}
            onChange={(dates) => dates && setDateRange(dates)}
            startDate={dateRange[0]}
            endDate={dateRange[1]}
            selectsRange
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] w-[200px] text-white pr-8"
            dateFormat="dd-MM-yyyy"
            onFocus={closeAllMenusNow}
            onCalendarOpen={closeAllMenusNow}
          />
          <FaCalendarAlt className="absolute top-2 right-2 text-blue-500 pointer-events-none" />
        </div>

        {/* Generate */}
        <button
          className={`px-4 py-1 rounded ${loading
            ? "bg-gray-400 cursor-not-allowed"
            : "bg-blue-500 cursor-pointer text-white hover:bg-blue-600 transition"
            }`}
          onClick={fetchData}
        >
          {loading ? "Loading..." : "Generate"}
        </button>

        {/* Export */}
        {!loading && filteredData.length > 0 && (
          <button
            onClick={exportToExcel}
            title="Export as Excel"
            aria-label="Export as Excel"
            className="cursor-pointer"
          >
            <FaFileExcel className="w-7 h-7 text-green-600 dark:text-green-400" />
          </button>
        )}
      </div>

      {/* Table Section */}
      <div
        className="w-full h-[75vh] pt-[10px] mt-[20px] bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]"
        style={{ contain: "paint" }}
      >
        {loading && (
          <div className="flex justify-center items-center h-full w-full">
            <div className="loader"></div>
          </div>
        )}

        {/* Shared scroll wrapper for header + body - both tables in one scrollable container */}
        <div
          ref={hScrollRef}
          id="main-section"
          className={`overflow-x-auto overflow-y-auto mt-5 ${loading ? "hidden" : ""}`}
          style={{
            whiteSpace: "nowrap",
            height: "calc(75vh - 60px)",
          }}
          onScroll={closeAllMenusNow} // scrolling table closes any open dropdown
        >
          {/* Single table with sticky header */}
          <table
            className="min-w-fit text-[0.875rem]"
            style={{
              borderCollapse: "separate",
              borderSpacing: 0,
              tableLayout: "fixed",
              width: `${visibleFrozenCols.reduce(
                (acc, col) => acc + (COL_WIDTHS[col] || 200),
                0
              ) +
                headers.length * DATE_COL_W
                }px`,
            }}
          >
            <colgroup>
              {visibleFrozenCols.map((col, i) => (
                <col
                  key={`frozen-${i}`}
                  style={{ width: `${COL_WIDTHS[col] || 200}px` }}
                />
              ))}
              {headers.map((_, i) => (
                <col key={`date-${i}`} style={{ width: `${DATE_COL_W}px` }} />
              ))}
            </colgroup>

            <thead className="text-white font-bold">
              {/* Header row 1: Titles */}
              <tr>
                {visibleFrozenCols.map((col, index) => (
                  <th
                    key={`h1-${col}`}
                    className="border"
                    style={{
                      ...stickyTopStyle(0, 140),
                      ...stickyColStyle(index, visibleFrozenCols, {
                        isHeader: true,
                        z: 150,
                      }),
                      minWidth: CELL_MIN_W,
                      width: `${COL_WIDTHS[col] || 200}px`,
                      textAlign: "center",
                    }}
                  >
                    {col}
                  </th>
                ))}
                {headers.map((date) => (
                  <th
                    key={`h1-date-${date}`}
                    className="border"
                    style={{
                      ...stickyTopStyle(0, 120),
                      minWidth: CELL_MIN_W,
                      width: `${DATE_COL_W}px`,
                      textAlign: "center",
                    }}
                  >
                    {formatDate(date)}
                  </th>
                ))}
              </tr>

              {/* Header row 2: Filters */}
              <tr>
                {visibleFrozenCols.map((field, index) => {
                  const opts = buildFilterOptions(field);
                  const id = `filter-${field}`;
                  const currentVals = (filters[field] || []).map((v) => ({
                    label: v,
                    value: v,
                  }));
                  const displayVals = currentVals; // ✅ show only truly selected items

                  return (
                    <th
                      key={`h2-${field}`}
                      className="border"
                      style={{
                        ...stickyTopStyle(1, 140),
                        ...stickyColStyle(index, visibleFrozenCols, {
                          isHeader: true,
                          z: 150,
                        }),
                        minWidth: CELL_MIN_W,
                        width: `${COL_WIDTHS[field] || 200}px`,
                        textAlign: "center",
                      }}
                    >
                      <div
                        className="relative z-[9999]"
                        style={{
                          lineHeight: "normal",
                          height: HDR2_H,
                          marginTop: "9px",
                        }}
                      >
                        <Select
                          isMulti
                          value={displayVals}
                          onChange={onChangeTableFilter(field, opts)}
                          options={opts}
                          components={{
                            Option: CheckboxOption,
                            ValueContainer: CompactValueContainer,
                            MultiValue: () => null,
                            MultiValueRemove: () => null,
                            MultiValueContainer: () => null,
                          }}
                          closeMenuOnSelect={false}
                          controlShouldRenderValue={false}
                          hideSelectedOptions={false}
                          className="text-[14px]"
                          classNamePrefix="rs"
                          menuPortalTarget={
                            typeof window !== "undefined" ? document.body : null
                          }
                          styles={{
                            control: (styles) => ({
                              ...styles,
                              backgroundColor: "#0D2D42",
                              border: "none",
                              minHeight: 32,
                              height: 32,
                              overflow: "hidden",
                            }),
                            valueContainer: (s) => ({
                              ...s,
                              paddingTop: 2,
                              paddingBottom: 2,
                            }),
                            indicatorsContainer: (s) => ({ ...s, height: 32 }),
                            menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                            menu: (styles) => ({
                              ...styles,
                              backgroundColor: "#0D2D42",
                              color: "white",
                              zIndex: 9999,
                              maxHeight: "300px",
                              overflowY: "auto",
                            }),
                            option: (s, { isSelected, isFocused }) => ({
                              ...s,
                              backgroundColor: isSelected
                                ? "#0461A9"
                                : isFocused
                                  ? "#1E88E5"
                                  : "#0D2D42",
                              color: "white",
                              display: "flex",
                              alignItems: "center",
                            }),
                          }}
                          {...selectMenuProps(id)}
                        />
                      </div>
                    </th>
                  );
                })}

                {headers.map((date) => (
                  <th
                    key={`h2-date-${date}`}
                    className="border"
                    style={{
                      ...stickyTopStyle(1, 120),
                      minWidth: CELL_MIN_W,
                      width: `${DATE_COL_W}px`,
                      textAlign: "center",
                    }}
                  >
                    <div
                      className="relative"
                      style={{
                        lineHeight: "normal",
                        height: HDR2_H,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <select
                        className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[110px] text-[14px]"
                        onChange={(e) =>
                          setFilters((prev) => ({
                            ...prev,
                            [date]: e.target.value,
                          }))
                        }
                        onFocus={closeAllMenusNow}
                      >
                        <option value="">All</option>
                        <option value="color:#ffa1a1ff">Critical</option>
                        <option value="color:#FFA500">Major</option>
                        <option value="color:#efd600">Minor</option>
                        <option value="color:#808080">Irradiance Unavailable</option>
                      </select>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredData.map((row) => (
                <tr key={row.Key} className="text-center">
                  {/* Frozen Columns */}
                  {visibleFrozenCols.map((col, index) => (
                    <td
                      key={`${row.Key}-${col}`}
                      className="border"
                      style={{
                        ...stickyColStyle(index, visibleFrozenCols, { z: 40 }),
                        minWidth: CELL_MIN_W,
                        width: `${COL_WIDTHS[col] || 200}px`,
                        height: 32,
                        backgroundClip: "padding-box",
                      }}
                    >
                      {row[col]}
                    </td>
                  ))}

                  {/* Date Cells */}
                  {row.values.map((val) => {
                    const num = parseFloat(val.availability);
                    const isNum = !Number.isNaN(num);

                    return (
                      <td
                        key={`${row.Key}-${val.date}`}
                        className="border"
                        style={{
                          backgroundColor: val.color,
                          color: ["#efd600", "#FFA500", "#ffa1a1ff"].includes(val.color) ? "#000000" : undefined,
                          borderColor: "white",
                          minWidth: CELL_MIN_W,
                          width: `${DATE_COL_W}px`,
                          height: 32,
                          overflow: "hidden",
                          whiteSpace: "nowrap",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {isNum ? `${num.toFixed(2)} %` : val.availability}
                      </td>
                    );
                  })}
                </tr>
              ))}

              {!loading && filteredData.length === 0 && (
                <tr>
                  <td
                    colSpan={headers.length + visibleFrozenCols.length}
                    className="p-4 text-white"
                  >
                    No data for the selected filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AvailabilityTable;
