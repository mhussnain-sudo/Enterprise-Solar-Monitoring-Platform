"use client";

import React, { useEffect, useState } from "react";
import axios from "axios";
import moment from "moment";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FaCalendarAlt } from "react-icons/fa";
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import config from "@/config";

// === Column widths (px) ===
const PX_INVERTER = 220;
const PX_MPPT = 130;
const PX_STRING = 130;
const PX_WATT = 130;
const PX_DATE = 120;

// === Header heights (px) ===
const HEADER_ROW_H = 55;

// === Left offsets for sticky columns ===
const LEFT_INVERTER = 1;
const LEFT_MPPT = LEFT_INVERTER + PX_INVERTER;
const LEFT_STRING = LEFT_MPPT + PX_MPPT;
const LEFT_WATT = LEFT_STRING + PX_STRING;

// === Sticky styles (pure JS) ===
const headerBg = "linear-gradient(90deg,#0461A9,#045A9E)";

const stickyColTD = (left, width) => ({
  position: "sticky",
  left,
  width,
  minWidth: width,
  maxWidth: width,
  zIndex: 30,
  background: "#0D2D42",
  boxSizing: "border-box",
});

const stickyColTH = (left, top, width) => ({
  position: "sticky",
  left,
  top,
  width,
  minWidth: width,
  maxWidth: width,
  zIndex: 120,
  background: headerBg,
  boxShadow: "inset -1px 0 0 rgba(255,255,255,0.12)",
  boxSizing: "border-box",
});

const stickyTH = (top, width) => ({
  position: "sticky",
  top,
  zIndex: 100,
  background: headerBg,
  width,
  minWidth: width,
  boxSizing: "border-box",
});

const StringTable = () => {
  const [selectedPlant, setSelectedPlant] = useState("Coca Cola Faisalabad");
  const baseUrl = config.BASE_URL;
  const apiUrl = config.API_URL;

  const [dateRange, setDateRange] = useState([
    moment().subtract(14, "days").toDate(), // start: 14 din pehle
    moment().subtract(1, "days").toDate(),  // end: kal
  ]);

  const [data, setData] = useState([]);
  const [filteredData, setFilteredData] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [filters, setFilters] = useState({});
  const [uniqueValues, setUniqueValues] = useState({});
  const [loading, setLoading] = useState(false);
  const [plants, setPlants] = useState([]);

  useEffect(() => {
    fetchPlants();
  }, []);

  const fetchPlants = async () => {
    try {
      const response = await fetch(`${baseUrl}plantname/allplantslist`);
      if (!response.ok) throw new Error("Failed to fetch plant list");
      const plantList = await response.json();
      setPlants(plantList);
    } catch (error) {
      console.error("Error fetching plant list:", error);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchData = async () => {
    setLoading(true);
    const [from, to] = dateRange;
    const payload = {
      resolution_option: 1,
      start_date: moment(from).format("YYYY-MM-DD"),
      end_date: moment(to || from).format("YYYY-MM-DD"),
      plant: selectedPlant,
      mppt: "",
      inverter: "",
      string: "",
    };

    try {
      const response = await axios.post(`${apiUrl}process_data`, payload);
      const rawData = response.data || [];

      if (rawData.length > 0) {
        const headerKeys = Object.keys(rawData[0])
          .filter((key) => key !== "Key")
          .sort((a, b) => +new Date(a) - +new Date(b));

        setHeaders(headerKeys);

        const formatted = rawData.map((row) => {
          const [Plant, Inverter, MPPT, String] = (row.Key || "----").split("-");
          // first available watts_per_string among date cells
          const firstWpsDate = headerKeys.find(
            (d) => row[d] && row[d].watts_per_string != null
          );
          const watts_per_string = firstWpsDate
            ? row[firstWpsDate].watts_per_string ?? 0
            : 0;

          const values = headerKeys.map((date) => ({
            date,
            performance_ratio: (row[date] && row[date].performance_ratio) ?? 0,  // switch to energy if needed
            color: (row[date] && row[date].color) || "",
            text_color: (row[date] && row[date].text_color) || "",
          }));

          return {
            Key: row.Key,
            Plant,
            Inverter,
            MPPT,
            String,
            watts_per_string,
            values,
          };
        });

        setData(formatted);
        setFilteredData(formatted);
        initUniqueValues(formatted, headerKeys);
      } else {
        setData([]);
        setFilteredData([]);
        setHeaders([]);
        setUniqueValues({});
      }
    } catch (error) {
      console.error("Error fetching:", error);
    } finally {
      setLoading(false);
    }
  };

  const initUniqueValues = (formatted, hdrs) => {
    const unique = (array) => [...new Set(array)];
    const result = {
      Inverter: unique(formatted.map((row) => row.Inverter)),
      MPPT: unique(formatted.map((row) => row.MPPT)),
      String: unique(formatted.map((row) => row.String)),
      "Watts/String": unique(formatted.map((row) => typeof row.watts_per_string === "number" ? row.watts_per_string.toFixed(2) : Number(row.watts_per_string).toFixed(2))),
    };
    hdrs.forEach((date) => {
      result[date] = unique(
        formatted.flatMap((row) =>
          row.values.filter((val) => val.date === date).map((val) => val.performance_ratio)
        )
      );
    });

    setUniqueValues(result);
    setFilters((prev) => {
      const nf = { ...prev };
      hdrs.forEach((h) => (nf[h] = ""));
      return nf;
    });
  };

  useEffect(() => {
    if (data.length && Object.keys(filters).length) {
      applyFilters();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, data]);

  const applyFilters = () => {
    const filtered = data.filter((row) => {
      const match = (field) => !filters[field] || row[field] === filters[field];
      const matches =
        match("Inverter") &&
        match("MPPT") &&
        match("String") &&
        (!filters["Watts/String"] ||
          row.watts_per_string === Number(filters["Watts/String"]));

      const matchesDates = headers.every((date) => {
        const filter = filters[date];
        if (!filter) return true;
        if (String(filter).startsWith("color:")) {
          const cellColor = row.values.find((val) => val.date === date)?.color;
          return cellColor === String(filter).split(":")[1];
        }
        return true;
      });

      return matches && matchesDates;
    });

    setFilteredData(filtered);
  };

  const handleFilterChange = (field, value) => {
    setFilters((prev) => ({ ...prev, [field]: value }));
  };

  const formatDate = (d) => moment(d).format("DD MMM YYYY");

  const exportToExcel = async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("StringData");

    const toARGB = (c) => {
      if (!c) return null;
      const color = String(c).trim().toLowerCase();
      // CSS named colors used in this project
      const named = {
        red: "FF0000", orange: "FFA500", yellow: "EFD600",
        grey: "808080", gray: "808080", white: "FFFFFF",
      };
      if (named[color]) return "FF" + named[color];

      if (color.startsWith("#")) {
        const hex = color.slice(1);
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

    sheet.addRow([
      "Inverter",
      "MPPT",
      "String",
      "Watts/String",
      ...headers.map((h) => formatDate(h)),
    ]);

    filteredData.forEach((row) => {
      const baseRow = [row.Inverter, row.MPPT, row.String, row.watts_per_string];
      const excelRow = sheet.addRow([
        ...baseRow,
        ...row.values.map((v) => v.performance_ratio),
      ]);

      row.values.forEach((val, idx) => {
        const cell = excelRow.getCell(5 + idx);
        const argb = toARGB(val.color);
        if (argb) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
        } else {
          cell.fill = undefined;
        }
        cell.numFmt = "#,##0.##";
      });
    });

    sheet.columns = [
      { width: 16 },
      { width: 12 },
      { width: 12 },
      { width: 14 },
      ...headers.map(() => ({ width: 12 })),
    ];

    const buffer = await workbook.xlsx.writeBuffer();
    saveAs(new Blob([buffer]), `Variance_Analysis_String_Level_kWh_${moment().format("YYYYMMDD_HHmmss")}.xlsx`);
  };

  return (
    <div className="p-2">
      {/* Top controls */}
      <div className="flex justify-end space-x-4 mb-8 items-center">
        <div className="flex items-center space-x-2">
          <label className="mr-2">Plant:</label>
          <select
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
            value={selectedPlant}
            onChange={(e) => setSelectedPlant(e.target.value)}
          >
            {plants.map((plant, index) => (
              <option key={index} value={plant}>
                {plant.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center space-x-2">
          <label className="mr-2">Interval:</label>
          <div className="text-[14px] relative inline-flex min-w-[180px]  z-[99999]">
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
          className={`px-4 py-1 rounded ${loading
            ? "bg-gray-400 cursor-not-allowed"
            : "bg-blue-500 cursor-pointer text-white hover:bg-blue-600 transition"
            }`}
          onClick={fetchData}
        >
          {loading ? "Loading..." : "Generate"}
        </button>

        {!loading && filteredData.length > 0 && (
          <button
            onClick={exportToExcel}
            className="px-4 py-1 rounded bg-blue-500 text-white hover:bg-blue-600 transition"
          >
            Export Excel
          </button>
        )}
      </div>

      {/* Table Section */}
      <div className="w-full h-[75vh] pt-[10px] mt-[20px] bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]">
        <div className="text-white  mb-4 text-left font-semibold text-xl leading-6 bg-gradient-to-r from-blue-500  p-2 rounded-lg shadow-lg">
          Values shown are Performance Ratio
        </div>
        {loading && (
          <div className="flex justify-center items-center h-full w-full">
            <div className="loader"></div>
          </div>
        )}
        <div
          id="main-section"
          className={`overflow-auto mt-5 max-h-[65vh] ${loading ? "hidden" : ""}`}
          style={{ overflowX: "auto", whiteSpace: "nowrap" }}
        >
          {/* border-separate ensures dropdown menus can overflow */}
          <table className="min-w-fit text-[0.875rem]" style={{ borderCollapse: "separate", borderSpacing: 0 }}>
            <colgroup>
              <col style={{ width: PX_INVERTER }} />
              <col style={{ width: PX_MPPT }} />
              <col style={{ width: PX_STRING }} />
              <col style={{ width: PX_WATT }} />
              {headers.map((_, i) => (
                <col key={i} style={{ width: PX_DATE }} />
              ))}
            </colgroup>
            {/* Make individual <th> sticky with controlled z-index; don't sticky the THEAD itself */}
            <thead className="text-white font-bold">
              <tr>
                <th className="p-4 border" style={stickyColTH(LEFT_INVERTER, 0, PX_INVERTER)}>Inverter</th>
                <th className="p-4 border" style={stickyColTH(LEFT_MPPT, 0, PX_MPPT)}>MPPT</th>
                <th className="p-4 border" style={stickyColTH(LEFT_STRING, 0, PX_STRING)}>String</th>
                <th className="p-4 border" style={stickyColTH(LEFT_WATT, 0, PX_WATT)}>kW/String</th>
                {headers.map((d) => (
                  <th key={d} className="p-4 border" style={stickyTH(0, PX_DATE)}>{formatDate(d)}</th>
                ))}
              </tr>

              {/* Row 2: Filters */}
              <tr>
                <th className="p-3 border align-top" style={stickyColTH(LEFT_INVERTER, HEADER_ROW_H, PX_INVERTER)}>
                  <select
                    className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[190px] text-[14px]"
                    onChange={(e) => handleFilterChange("Inverter", e.target.value)}
                  >
                    <option value="">All</option>
                    {uniqueValues["Inverter"]?.map((val) => (
                      <option key={val} value={val} >
                        {val}
                      </option>
                    ))}
                  </select>
                </th>
                <th className="p-3 border align-top" style={stickyColTH(LEFT_MPPT, HEADER_ROW_H, PX_MPPT)}>
                  <select
                    className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-full text-[14px]"
                    onChange={(e) => handleFilterChange("MPPT", e.target.value)}
                  >
                    <option value="">All</option>
                    {uniqueValues["MPPT"]?.map((val) => (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    ))}
                  </select>
                </th>
                <th className="p-3 border align-top" style={stickyColTH(LEFT_STRING, HEADER_ROW_H, PX_STRING)}>
                  <select
                    className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-full text-[14px]"
                    onChange={(e) => handleFilterChange("String", e.target.value)}
                  >
                    <option value="">All</option>
                    {uniqueValues["String"]?.map((val) => (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    ))}
                  </select>
                </th>
                <th className="p-3 border align-top" style={stickyColTH(LEFT_WATT, HEADER_ROW_H, PX_WATT)}>
                  <select
                    className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-full text-[14px]"
                    onChange={(e) => handleFilterChange("Watts/String", e.target.value)}
                  >
                    <option value="">All</option>
                    {uniqueValues["Watts/String"]?.map((val) => (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    ))}
                  </select>
                </th>
                {headers.map((date) => (
                  <th key={date} className="p-3 border" style={stickyTH(HEADER_ROW_H, PX_DATE)}>
                    <select
                      className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-full text-[14px]"
                      onChange={(e) => handleFilterChange(date, e.target.value)}
                    >
                      <option value="">All</option>
                      <option value="color:#ffa1a1ff">Critical</option>
                      <option value="color:orange">Major</option>
                      <option value="color:#efd600">Minor</option>
                      <option value="color:grey">Irridiance Unavailable</option>
                    </select>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {filteredData.map((row) => (
                <tr key={row.Key} className="text-center">
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_INVERTER, PX_INVERTER) }}>
                    {row.Inverter}
                  </td>
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_MPPT, PX_MPPT) }}>
                    {row.MPPT}
                  </td>
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_STRING, PX_STRING) }}>
                    {row.String}
                  </td>
                  <td className="p-1 border align-top" style={{ ...stickyColTD(LEFT_WATT, PX_WATT) }}>
                    {typeof row.watts_per_string === "number"
                      ? row.watts_per_string.toFixed(2)
                      : Number(row.watts_per_string).toFixed(2)} kW
                  </td>
                  {row.values.map((val) => (
                    <td
                      key={val.date}
                      className="p-1 border align-top"
                      style={{ width: PX_DATE, minWidth: PX_DATE, backgroundColor: val.color || undefined, color: val.text_color || "white", borderColor: "white" }}
                    >
                      {typeof val.performance_ratio === "number" ? val.performance_ratio.toFixed(2) : val.performance_ratio}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default StringTable;
