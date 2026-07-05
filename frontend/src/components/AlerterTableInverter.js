"use client";

import React, { useEffect, useMemo, useState, useCallback } from "react";
import axios from "axios";
import moment from "moment";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FaCalendarAlt } from "react-icons/fa";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import Select, { components } from "react-select";
import config from "@/config";

// === Column widths (px) ===
const PX_PLANT = 390;
const PX_INV = 270;
const PX_WATT = 140;
const PX_DATE = 140;

// === Header heights (px) ===
const HEADER_ROW_H = 55;

// === Left offsets for sticky columns ===
const LEFT_PLANT = 1;
const LEFT_INV = 417;
const LEFT_WATT = 713;

// === Sticky styles (pure JS, no TS) ===
const headerBg = "linear-gradient(90deg,#0461A9,#045A9E)";
const stickyColTD = (left) => ({
  position: "sticky",
  left,
  zIndex: 3,
  background: "#0D2D42",
});
const stickyColTH = (left, top) => ({
  position: "sticky",
  left,
  top,
  zIndex: 12,
  background: headerBg,
  boxShadow: "inset -1px 0 0 rgba(255,255,255,0.12)",
});
const stickyTH = (top) => ({
  position: "sticky",
  top,
  zIndex: 10,
  background: headerBg,
});

// === react-select custom pieces ===
const CheckboxOption = (props) => {
  const { isSelected, label } = props;
  return (
    <components.Option {...props}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input type="checkbox" checked={isSelected} onChange={() => null} />
        <span className="truncate">{label}</span>
      </div>
    </components.Option>
  );
};

const HideMultiValue = () => null;

const CollapsedValueContainer = (props) => {
  const values = props.getValue?.() || [];

  // Determine the display text and counter
  let displayText = "All";
  let counter = null;

  if (values.length === 1) {
    displayText = values[0].label;
  } else if (values.length > 1) {
    displayText = values[0].label;
    counter = `+${values.length - 1}`;
  }

  return (
    <components.ValueContainer {...props}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          width: "100%",
          gap: "4px",
        }}
        title={values.map((v) => v.label).join(", ")}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            flex: counter ? "0 1 auto" : "1 1 auto",
            minWidth: 0,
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
    </components.ValueContainer>
  );
};

// --- helper: parse Key "<Plant>-<InverterSN>" using LAST hyphen ---
const parseInverterKey = (k) => {
  const s = String(k || "");
  const i = s.lastIndexOf("-");
  if (i === -1) return { Plant: s.trim(), Inverter: "" };
  return { Plant: s.slice(0, i).trim(), Inverter: s.slice(i + 1).trim() };
};

const InverterTable = () => {
  const apiUrl = config.API_URL;

  const [dateRange, setDateRange] = useState([
    moment().subtract(14, "days").toDate(), // start: 14 din pehle
    moment().subtract(1, "days").toDate(),  // end: kal
  ]);

  const [data, setData] = useState([]);
  const [filteredData, setFilteredData] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [filters, setFilters] = useState({});
  const [loading, setLoading] = useState(false);

  /** Only one dropdown (react-select or native) open at a time */
  const [openDropdownId, setOpenDropdownId] = useState(null);
  const openMenu = useCallback((id) => setOpenDropdownId(id), []);
  const closeMenu = useCallback((id) => {
    setOpenDropdownId((curr) => (curr === id ? null : curr));
  }, []);
  const isMenuOpen = useCallback((id) => openDropdownId === id, [openDropdownId]);
  const closeAllMenusNow = useCallback(() => setOpenDropdownId(null), []);

  /** Close any open react-select when clicking anywhere outside any select */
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


  useEffect(() => {
    fetchData();
    // eslint-disable-next-line
  }, []);

  const fetchData = async () => {
    setLoading(true);
    const [from, to] = dateRange;
    const payload = {
      start_date: moment(from).format("YYYY-MM-DD"),
      end_date: moment(to).format("YYYY-MM-DD"),
      level: "inverter",
    };

    try {
      const { data: raw } = await axios.post(`${apiUrl}process_data_inverter`, payload);
      const rawData = raw || [];

      if (rawData.length > 0) {
        const headerKeys = Object.keys(rawData[0])
          .filter((k) => k !== "Key")
          .sort((a, b) => {
            const ma = moment(a, "YYYY-MM-DD", true).isValid() ? moment(a, "YYYY-MM-DD") : moment(a);
            const mb = moment(b, "YYYY-MM-DD", true).isValid() ? moment(b, "YYYY-MM-DD") : moment(b);
            return ma.valueOf() - mb.valueOf();
          });
        setHeaders(headerKeys);

        const formatted = rawData.map((row) => {
          const { Plant, Inverter } = parseInverterKey(row.Key);

          const findWatts = () => {
            for (const d of headerKeys) {
              const w = row[d]?.watts_per_string;
              if (typeof w === "number") return w;
              if (w != null && !Number.isNaN(Number(w))) return Number(w);
            }
            return 0;
          };

          return {
            Key: row.Key,
            Plant,
            Inverter,
            MPPT: "",
            String: "",
            watts_per_string: findWatts(),
            values: headerKeys.map((date) => ({
              date,
              performance: row[date]?.performance ?? 0,
              color: row[date]?.color || "white",
              text_color: row[date]?.text_color || "",
            })),
          };
        });

        setData(formatted);
        setFilteredData(formatted);

        const defaults = { Plant: [], Inverter: [], "Watts/Inverter": [] };
        headerKeys.forEach((h) => (defaults[h] = ""));
        setFilters(defaults);
      } else {
        setData([]);
        setFilteredData([]);
        setHeaders([]);
        setFilters({});
      }
    } catch (e) {
      console.error("Error fetching:", e);
    } finally {
      setLoading(false);
    }
  };

  // Options
  const plantOptions = useMemo(() => {
    const set = new Set(data.map((r) => r.Plant).filter(Boolean));
    return [...set].map((v) => ({ value: v, label: v }));
  }, [data]);

  const inverterOptions = useMemo(() => {
    const selectedPlants = filters?.Plant || [];
    const set = new Set(
      data
        .filter((r) => selectedPlants.length === 0 || selectedPlants.includes(r.Plant))
        .map((r) => r.Inverter)
        .filter(Boolean)
    );
    return [...set].map((v) => ({ value: v, label: v }));
  }, [data, filters?.Plant]);

  // rows filtered ONLY by Plant + Inverter → used to derive Watts options
  const filteredByPI = useMemo(() => {
    const selectedPlants = filters?.Plant || [];
    const selectedInverters = filters?.Inverter || [];
    return data.filter(
      (r) =>
        (selectedPlants.length === 0 || selectedPlants.includes(r.Plant)) &&
        (selectedInverters.length === 0 || selectedInverters.includes(r.Inverter))
    );
  }, [data, filters?.Plant, filters?.Inverter]);

  // Watts options from filtered rows (NOT all rows)
  const wattsOptions = useMemo(() => {
    const set = new Set(
      filteredByPI.map((r) => Number(r.watts_per_string)).filter((n) => !Number.isNaN(n))
    );
    return [...set].sort((a, b) => a - b).map((n) => ({ value: n, label: n.toFixed(2) }));
  }, [filteredByPI]);

  // Filtering
  const inArr = (arr, val) =>
    Array.isArray(arr) ? arr.length === 0 || arr.includes(val) : true;

  useEffect(() => {
    if (!data.length || !Object.keys(filters).length) return;
    const wattsSelected = Array.isArray(filters["Watts/Inverter"])
      ? filters["Watts/Inverter"].map((v) => Number(v)).filter((v) => !Number.isNaN(v))
      : [];

    const out = data.filter((row) => {
      const basic =
        inArr(filters["Plant"], row.Plant) &&
        inArr(filters["Inverter"], row.Inverter) &&
        (wattsSelected.length === 0 || wattsSelected.includes(Number(row.watts_per_string)));
      if (!basic) return false;

      return headers.every((date) => {
        const f = filters[date];
        if (!f) return true;
        if (typeof f === "string" && f.startsWith("color:")) {
          const cell = row.values.find((v) => v.date === date)?.color;
          return cell === f.split(":")[1];
        }
        return true;
      });
    });

    setFilteredData(out);
  }, [filters, data, headers]);

  // Handlers
  const handleMultiChange = (field) => (selected) => {
    const values = selected?.map((o) => o.value) || [];
    setFilters((prev) => {
      const next = { ...prev, [field]: values };

      // If Plant changes, clear Inverter
      if (field === "Plant") next["Inverter"] = [];

      // If Plant or Inverter changes, keep only allowed Watts
      if (field === "Plant" || field === "Inverter") {
        const selectedPlants = field === "Plant" ? values : (next["Plant"] || []);
        const selectedInverters = field === "Inverter" ? values : (next["Inverter"] || []);

        const rows = data.filter(
          (r) =>
            (selectedPlants.length === 0 || selectedPlants.includes(r.Plant)) &&
            (selectedInverters.length === 0 || selectedInverters.includes(r.Inverter))
        );

        const allowed = new Set(
          rows.map((r) => Number(r.watts_per_string)).filter((n) => !Number.isNaN(n))
        );

        next["Watts/Inverter"] = (prev["Watts/Inverter"] || []).filter((n) =>
          allowed.has(Number(n))
        );
      }

      return next;
    });
  };

  const handleDateColorFilterChange = (field, value) =>
    setFilters((p) => ({ ...p, [field]: value }));

  const clearAllFilters = () => {
    const reset = { Plant: [], Inverter: [], "Watts/Inverter": [] };
    headers.forEach((h) => (reset[h] = ""));
    setFilters(reset);
  };

  const formatDate = (d) => moment(d).format("DD MMM YYYY");

  // Export
  const exportToExcel = async () => {
    const wb = new ExcelJS.Workbook();
    const sh = wb.addWorksheet("Inverter_Level");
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
    sh.addRow(["Plant", "Inverter", "Watts/Inverter", ...headers.map((h) => moment(h).format("DD MMM YYYY"))]);
    filteredData.forEach((row) => {
      const r = sh.addRow([row.Plant, row.Inverter, row.watts_per_string, ...row.values.map((v) => v.performance)]);
      row.values.forEach((val, i) => {
        const cell = r.getCell(4 + i);
        const argb = toARGB(val.color);
        if (argb) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
      });
    });
    const buf = await wb.xlsx.writeBuffer();
    saveAs(new Blob([buf]), `Variance_Analysis_Inverter_Level_PR_${moment().format("YYYYMMDD_HHmmss")}.xlsx`);
  };

  // react-select styles (dark)
  const rsStyles = {
    container: (base) => ({ ...base, width: "100%" }),
    control: (base, state) => ({
      ...base,
      backgroundColor: "#0D2D42",
      borderColor: state.isFocused ? "#3B82F6" : "#1F3A4D",
      boxShadow: "none",
      minHeight: 32,
      height: 32,
      width: "100%",
      maxWidth: "100%",
      overflow: "hidden",
    }),
    valueContainer: (base) => ({
      ...base,
      padding: "2px 8px",
      display: "flex",
      flexWrap: "nowrap",
      alignItems: "center",
      minHeight: 32,
      height: 32,
      maxWidth: "100%",
      whiteSpace: "nowrap",
      overflow: "hidden",
    }),
    placeholder: (base) => ({
      ...base,
      color: "white",
      marginLeft: 2,
      marginRight: 2,
      lineHeight: "20px",
    }),
    input: (base) => ({ ...base, color: "white", margin: 0, padding: 0 }),
    multiValue: (base) => ({ ...base, display: "none" }),
    multiValueLabel: (base) => ({ ...base, display: "none" }),
    multiValueRemove: (base) => ({ ...base, display: "none" }),
    menuPortal: (base) => ({ ...base, zIndex: 99999 }),
    menu: (base) => ({ ...base, backgroundColor: "#0D2D42", color: "#fff" }),
    option: (base, s) => ({
      ...base,
      backgroundColor: s.isFocused ? "#124567" : "#0D2D42",
      color: "white",
      ":active": { backgroundColor: "#124567" },
      whiteSpace: "nowrap",
      textOverflow: "ellipsis",
      overflow: "hidden",
    }),
    clearIndicator: (base) => ({ ...base, color: "#9CC9FF" }),
    dropdownIndicator: (base) => ({ ...base, color: "#9CC9FF" }),
    indicatorsContainer: (base) => ({ ...base, paddingRight: 6 }),
  };

  const multiSelectComponents = {
    Option: CheckboxOption,
    ValueContainer: CollapsedValueContainer,
    MultiValue: HideMultiValue,
    MultiValueContainer: HideMultiValue,
    MultiValueRemove: HideMultiValue,
  };

  return (
    <div className="p-2">
      {/* Controls */}
      <div className="flex flex-wrap justify-end gap-3 mb-8 items-center">
        <div className="flex items-center space-x-2">
          <label className="mr-2">Interval:</label>
          <div className="text-[14px] relative inline-flex min-w[180px] z-50">
            <DatePicker
              selected={dateRange[0]}
              onChange={(dates) => dates && setDateRange(dates)}
              startDate={dateRange[0]}
              endDate={dateRange[1]}
              selectsRange
              className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] w-[200px] text-white pr-8"
              dateFormat="dd-MM-yyyy"
              // ⬇️ NEW
              maxDate={moment().subtract(1, "day").toDate()}                 // block today & future
              filterDate={(d) => moment(d).isBefore(moment().startOf("day"))} // only strictly < today
            />
            <FaCalendarAlt className="absolute top-2 right-2 text-blue-500 pointer-events-none" />
          </div>
        </div>

        <button
          className={`px-4 py-1 rounded ${loading ? "bg-gray-400 cursor-not-allowed" : "bg-blue-500 text-white hover:bg-blue-600"}`}
          onClick={fetchData}
        >
          {loading ? "Loading..." : "Generate"}
        </button>

        {!loading && filteredData.length > 0 && (
          <button onClick={exportToExcel} className="px-4 py-1 rounded bg-blue-500 hover:bg-blue-600 text-white">
            Export Excel
          </button>
        )}
      </div>

      {/* Table */}
      <div className="w-full h-[75vh] pt-[10px] mt-[20px] bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]">
        <div className="text-white mb-4 text-left font-semibold text-xl leading-6 bg-gradient-to-r from-blue-500  p-2 rounded-lg shadow-lg">
          Values shown are Performance Ratio
        </div>
        {loading && (
          <div className="flex justify-center items-center h-full w-full">
            <div className="loader" />
          </div>
        )}

        <div
          id="main-section"
          className={`overflow-auto mt-5 max-h-[65vh] ${loading ? "hidden" : ""}`}
          style={{ overflowX: "auto", whiteSpace: "nowrap" }}
        >
          <table className=" min-w-fit text-[0.875rem]" style={{ borderCollapse: "separate", borderSpacing: 0 }}>
            <colgroup>
              <col style={{ width: PX_PLANT }} />
              <col style={{ width: PX_INV }} />
              <col style={{ width: PX_WATT }} />
              {headers.map((_, i) => (
                <col key={i} style={{ width: PX_DATE }} />
              ))}
            </colgroup>

            <thead className="text-white font-bold">
              <tr>
                <th className="p-4 border" style={stickyColTH(LEFT_PLANT, 0)}>Plant</th>
                <th className="p-4 border" style={stickyColTH(LEFT_INV, 0)}>Inverter</th>
                <th className="p-4 border" style={stickyColTH(LEFT_WATT, 0)}>kW/Inverter</th>
                {headers.map((d) => (
                  <th key={d} className="p-4 border" style={stickyTH(0)}>{formatDate(d)}</th>
                ))}
              </tr>

              {/* Filter row */}
              <tr>
                <th className="p-3 border align-top" style={stickyColTH(LEFT_PLANT, HEADER_ROW_H)}>
                  <div style={{ width: PX_PLANT }}>
                    <Select
                      isMulti
                      options={plantOptions}
                      value={plantOptions.filter((o) => (filters["Plant"] || []).includes(o.value))}
                      onChange={handleMultiChange("Plant")}
                      placeholder="All"
                      styles={rsStyles}
                      closeMenuOnSelect={false} // Keeping the menu open for multiple selection
                      controlShouldRenderValue={false} // Hide the selected value in the control
                      hideSelectedOptions={false} // Show selected options in the dropdown
                      components={multiSelectComponents} // Custom components (CheckboxOption, etc.)
                      classNamePrefix="rs"
                      menuPortalTarget={typeof window !== "undefined" ? document.body : null}
                      menuPosition="fixed"
                      // Use menuIsOpen to control the visibility of the dropdown
                      menuIsOpen={openDropdownId === "plant-select"}  // Only open when the plant dropdown is selected
                      onMenuOpen={() => openMenu("plant-select")}
                      onMenuClose={() => closeMenu("plant-select")}
                    />
                  </div>
                </th>


                <th className="p-3 border align-top" style={stickyColTH(LEFT_INV, HEADER_ROW_H)}>
                  <div style={{ width: PX_INV }}>
                    <Select
                      isMulti
                      options={inverterOptions}
                      value={inverterOptions.filter((o) => (filters["Inverter"] || []).includes(o.value))}
                      onChange={handleMultiChange("Inverter")}
                      placeholder="All"
                      styles={rsStyles}
                      closeMenuOnSelect={false} // Keeps the menu open after selection for multiple selections
                      controlShouldRenderValue={false} // Hide the selected value in the control
                      hideSelectedOptions={false} // Show selected options in the dropdown
                      components={multiSelectComponents} // Custom components (CheckboxOption, etc.)
                      classNamePrefix="rs"
                      menuPortalTarget={typeof window !== "undefined" ? document.body : null}
                      menuPosition="fixed"
                      // Use menuIsOpen to control the visibility of the dropdown
                      menuIsOpen={openDropdownId === "inverter-select"}  // Only open this dropdown when selected
                      onMenuOpen={() => openMenu("inverter-select")}
                      onMenuClose={() => closeMenu("inverter-select")}
                    />
                  </div>
                </th>


                <th className="p-3 border align-top" style={stickyColTH(LEFT_WATT, HEADER_ROW_H)}>
                  <div style={{ width: PX_WATT }}>
                    <Select
                      isMulti
                      options={wattsOptions}
                      value={wattsOptions.filter((o) => (filters["Watts/Inverter"] || []).includes(o.value))}
                      onChange={handleMultiChange("Watts/Inverter")}
                      placeholder="All"
                      styles={rsStyles}
                      closeMenuOnSelect={false} // Keeps the menu open after selection for multiple selections
                      controlShouldRenderValue={false} // Hide the selected value in the control
                      hideSelectedOptions={false} // Show selected options in the dropdown
                      components={multiSelectComponents} // Custom components (CheckboxOption, etc.)
                      classNamePrefix="rs"
                      menuPortalTarget={typeof window !== "undefined" ? document.body : null}
                      menuPosition="fixed"
                      // Use menuIsOpen to control the visibility of the dropdown
                      menuIsOpen={openDropdownId === "watts-select"}  // Only open this dropdown when selected
                      onMenuOpen={() => openMenu("watts-select")}
                      onMenuClose={() => closeMenu("watts-select")}
                    />
                  </div>
                </th>


                {headers.map((date) => (
                  <th key={date} className="p-3 border" style={stickyTH(HEADER_ROW_H)}>
                    <div style={{ width: PX_DATE }}>
                      <select
                        className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] w-full text-white text-[14px] overflow-hidden"
                        value={filters[date] || ""}
                        onChange={(e) => handleDateColorFilterChange(date, e.target.value)}
                        onFocus={closeAllMenusNow} // Close any other open dropdowns when this dropdown is focused
                      >
                        <option value="">All</option>
                        <option value="color:#ffa1a1ff">Critical</option>
                        <option value="color:orange">Major</option>
                        <option value="color:#efd600">Minor</option>
                        <option value="color:grey">Irridiance Unavailable</option>
                      </select>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredData.map((row) => (
                <tr key={row.Key} className="text-center">
                  {/* <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_PLANT), width: PX_PLANT }}> */}
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_PLANT), width: PX_PLANT }}>
                    {row.Plant}
                  </td>
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_INV), width: PX_INV }}>
                    {row.Inverter}
                  </td>
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_WATT), width: PX_WATT }}>
                    {typeof row.watts_per_string === "number" ? row.watts_per_string.toFixed(2) : row.watts_per_string} kW
                  </td>

                  {row.values.map((val) => (
                    <td key={val.date} className="p-1 border align-top" style={{ width: PX_DATE, backgroundColor: val.color, color: val.text_color || "white", borderColor: "white" }}>
                      {typeof val.performance === "number" ? val.performance.toFixed(2) : val.performance}
                    </td>
                  ))}
                </tr>
              ))}

              {!loading && filteredData.length === 0 && (
                <tr>
                  <td colSpan={3 + headers.length} className="p-4 text-gray-300">
                    No data found for the selected filters/date range.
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

export default InverterTable;
