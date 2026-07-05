import { useState, useEffect, useLayoutEffect, useRef } from "react";
import config from "@/config";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FaCalendarAlt } from "react-icons/fa";
import Select, { components } from "react-select";
// AmCharts imports for version 4
import * as am4core from "@amcharts/amcharts4/core";
import * as am4charts from "@amcharts/amcharts4/charts";
import am4themes_animated from "@amcharts/amcharts4/themes/animated";
import SelectFieldDropdown from "./selectField/SelectFieldDropdown";

export default function CascadingDropdowns() {
  const today = new Date();
  const [plants, setPlants] = useState([]);
  const [selectedPlant, setSelectedPlant] = useState("");
  const [primaryType, setPrimaryType] = useState("");
  const [secondaryType, setSecondaryType] = useState("");
  const [selectedResolution, setSelectedResolution] = useState("5 Mins");

  const [inverterOptions, setInverterOptions] = useState([]);
  const [mpptOptions, setMpptOptions] = useState([]);

  const [selectedInverter, setSelectedInverterprimary] = useState([]); // <- important
  // <- important

  const [paramOptions, setParamOptions] = useState([]);
  const [selectedParams, setSelectedParams] = useState([]);
  console.log(selectedParams);

  const [selectedMppt, setSelectedMppt] = useState([]);
  const [selectedMpptParamsSecondary, setSelectedMpptParamsSecondary] =
    useState([]); // must be present
  // must be present
  const [pvOptions, setPvOptions] = useState([]);
  const [selectedPv, setSelectedPv] = useState([]);
  const [selectedPvParams, setSelectedPvParams] = useState([]);
  const [selectedPvParamsSecondary, setSelectedPvParamsSecondary] = useState(
    []
  );

  // 🔹 Primary inverter ke liye
  const [selectedParamsPrimary, setselectedParamsPrimary] = useState([]);
  console.log(selectedParamsPrimary);
  const [selectedParamsSecondary, setSelectedParamsSecondary] = useState([]);
  console.log(selectedParamsSecondary);
  // 🔹 Secondary inverter ke liye

  const [selectedInverterSecondary, setSelectedInverterSecondary] = useState(
    []
  );
  const [selectedMpptSecondary, setSelectedMpptSecondary] = useState("");
  const [selectedPvSecondary, setSelectedPvSecondary] = useState("");

  const [dateRange, setDateRange] = useState([today, today]);
  const [loading, setLoading] = useState(false);

  // Chart data
  const [primaryChartData, setPrimaryChartData] = useState([]);
  const [secondaryChartData, setSecondaryChartData] = useState([]);
  const chartRef = useRef(null);

  const [startDate, endDate] = dateRange;

  useEffect(() => {
    fetchPlants();
  }, []);

  const fetchPlants = async () => {
    try {
      const response = await fetch(`${config.BASE_URL}plantname/allplantslist`);
      const plantList = await response.json();
      setPlants(plantList);
    } catch (error) {
      console.error("Error fetching plant list:", error);
    }
  };

  const fetchInverters = async (plant) => {
    const response = await fetch(
      `${config.BASE_URL}general-dropdown/get_dropdown_list`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plant }),
      }
    );
    const data = await response.json();

    setInverterOptions(
      data.inverters.map((item) => ({
        value: item.sn,
        label: item.sn,
        inverterParams: data.paramMappings?.inverter || {},
      }))
    );
  };

  useEffect(() => {
    if (selectedInverter.length > 0) {
      const inverter = inverterOptions.find(
        (opt) => opt.value === selectedInverter[0]
      );
      if (inverter && inverter.inverterParams) {
        const keys = Object.keys(inverter.inverterParams);
        setParamOptions(keys.map((k) => ({ value: k, label: k })));
      }
    } else {
      setParamOptions([]);
    }
  }, [selectedInverter, inverterOptions]);

  const fetchMppts = async (plant) => {
    const response = await fetch(
      `${config.BASE_URL}general-dropdown/get_dropdown_list`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plant }),
      }
    );

    const data = await response.json();
    const mppts = [];

    data.inverters.forEach((item) => {
      item.mppts.forEach((m) => {
        // 🔹 exact backend param
        const backendParam = m.mppt; // mppt_5_cap, mppt_7_cap, etc.
        const sn = item.sn; // ES23C0014748

        mppts.push({
          value: `${sn}_${backendParam}`, // payload ke liye exact match
          label: `${sn} - ${backendParam}`, // user-friendly
          params: data.paramMappings?.mppt || {}, // actual params object
        });
      });
    });

    setMpptOptions(mppts);
  };

  // ✅ Fetch PVs with params
  const fetchPvs = async (plant) => {
    try {
      const response = await fetch(
        `${config.BASE_URL}general-dropdown/get_dropdown_list`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plant }),
        }
      );
      const data = await response.json();

      const pvs = [];

      (data.inverters || []).forEach((item) => {
        (item.mppts || []).forEach((m) => {
          (m.strings || []).forEach((pvEntry) => {
            // pvEntry can be string like "pv4" or object like { pv: "pv4", params: [...] }
            let pvName;
            let pvParams = [];

            if (typeof pvEntry === "string") {
              pvName = pvEntry;
            } else if (pvEntry && typeof pvEntry === "object") {
              pvName = pvEntry.pv ?? pvEntry.name ?? String(pvEntry);
            } else {
              pvName = String(pvEntry);
            }
            // Always use the global mapping keys for PV params
            pvParams = Object.keys(data.paramMappings?.pv || {});

            // PV array build karte waqt
            const value = `${item.sn}_${m.mppt}_${pvName}`; // no uppercase, no replace

            const label = value;

            pvs.push({
              value,
              label,
              params: pvParams, // array of param names (may be empty)
            });
          });
        });
      });

      setPvOptions(pvs);
    } catch (err) {
      console.error("fetchPvs error:", err);
      setPvOptions([]);
    }
  };

  const formatDate = (date) => {
    if (!date) return null;
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };

  const handleGenerate = async () => {
    // Validate the required fields (Primary and Secondary axis can both be selected)
    if (
      !selectedPlant ||
      !primaryType ||
      !startDate ||
      !endDate ||
      !selectedResolution
    ) {
      alert(
        "⚠️ Please fill in all the selections (Plant, Primary Type, Date Range, and Resolution)."
      );
      return;
    }

    // If Secondary Type is selected but no secondary inverter/mppt/pv is selected, show an alert
    if (
      secondaryType &&
      !(
        selectedInverterSecondary.length ||
        selectedMpptSecondary.length ||
        selectedPvSecondary.length
      ) &&
      !selectedParamsSecondary.length
    ) {
      alert("⚠️ Please select a secondary inverter/MPPT/PV.");
      return;
    }

    const formatSelection = (val) => {
      if (!val) return "";
      const snMatch = val.match(/^[A-Z0-9]+/i);
      const sn = snMatch ? snMatch[0].toUpperCase() : "";
      let rest = val.substring(sn.length);

      if (/MPPT/i.test(rest)) {
        rest = rest
          .replace(/MPPT/i, "mppt_")
          .replace(/__+/g, "_")
          .toLowerCase();
      } else if (/PV/i.test(rest)) {
        rest = rest.replace(/PV/i, "pv");
      }
      return `${sn}${rest}`;
    };

    // 🔹 Build objects with params included
    const buildPayloadArray = (type, values, params) => {
      if (!values?.length) return [];
      return [
        {
          ids: values.map((val) => formatSelection(val)), // ✅ backend expects array
          params: params || [], // params apply to all ids
        },
      ];
    };

    const payload = {
      plant: selectedPlant,
      primary: buildPayloadArray(
        primaryType,
        primaryType === "inverter"
          ? selectedInverter
          : primaryType === "mppt"
          ? selectedMppt
          : selectedPv,
        selectedParamsPrimary
      ),
      secondary: secondaryType
        ? buildPayloadArray(
            secondaryType,
            secondaryType === "inverter"
              ? selectedInverterSecondary
              : secondaryType === "mppt"
              ? selectedMpptSecondary
              : selectedPvSecondary,
            selectedParamsSecondary
          )
        : [], // Secondary is included only if it's selected
      startDate: formatDate(startDate),
      endDate: formatDate(endDate || startDate),
      resolution: selectedResolution,
    };

    console.log("✅ Final Payload:", payload);

    setLoading(true);

    try {
      const response = await fetch(
        `${config.BASE_URL}general-dropdown/compare-hourly-data`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      if (!response.ok) throw new Error("Error generating comparison data");
      const result = await response.json();

      if (result.primary?.length || result.secondary?.length) {
        setPrimaryChartData(result.primary);
        setSecondaryChartData(result.secondary);
      } else {
        setPrimaryChartData([]);
        setSecondaryChartData([]);
        alert("⚠️ No data found for given filters.");
      }
    } catch (error) {
      console.error("❌ Error generating graph:", error);
      alert("Something went wrong while fetching graph data!");
    } finally {
      setLoading(false);
    }
  };

  useLayoutEffect(() => {
    if (!primaryChartData.length && !secondaryChartData.length) return;

    if (chartRef.current) chartRef.current.innerHTML = "";

    am4core.useTheme(am4themes_animated);
    const chart = am4core.create(chartRef.current, am4charts.XYChart);
    chart.dateFormatter.timezone = "Asia/Karachi"; // Set timezone
    chart.logo.disabled = true;

    // --- X Axis ---
    const xAxis = chart.xAxes.push(new am4charts.DateAxis());
    xAxis.groupData = false;
    xAxis.skipEmptyPeriods = true;
    xAxis.renderer.grid.template.stroke = am4core.color("#ffffff");
    xAxis.renderer.labels.template.fill = am4core.color("#ffffff");
    xAxis.renderer.labels.template.fontSize = 11;
    xAxis.renderer.labelRotation = 0;
    xAxis.renderer.autoScale = false;
    xAxis.renderer.minLabelPosition = 0.02;
    xAxis.renderer.maxLabelPosition = 0.98;
    xAxis.renderer.labels.template.truncate = false;
    xAxis.renderer.labels.template.wrap = true;
    xAxis.renderer.minGridDistance = 30;
    xAxis.baseInterval = { timeUnit: "minute", count: 5 };
    chart.dateFormatter.inputDateFormat = "yyyy-MM-dd HH:mm:ss";
    xAxis.tooltipDateFormat = "yyyy-MM-dd HH:mm";
    xAxis.renderer.labels.template.fill = am4core.color("#ffffff");
    xAxis.renderer.minGridDistance = 60;

    // --- Y Axes ---
    const yAxisLeft = chart.yAxes.push(new am4charts.ValueAxis());
    yAxisLeft.renderer.grid.template.stroke = am4core.color("#ffffff");
    yAxisLeft.title.text = selectedParamsPrimary.length
      ? selectedParamsPrimary.join(", ")
      : "Primary"; // Dynamically set Primary Y-Axis title
    yAxisLeft.renderer.labels.template.fill = am4core.color("#ffffff");
    yAxisLeft.renderer.labels.template.fontSize = 12;
    yAxisLeft.extraMax = 0.1;
    yAxisLeft.maxPrecision = 2;
    yAxisLeft.title.fill = am4core.color("#ffffff");
    yAxisLeft.title.fontSize = 12;
    yAxisLeft.title.rotation = 270;
    yAxisLeft.title.align = "center";
    yAxisLeft.title.valign = "middle";

    const yAxisRight = chart.yAxes.push(new am4charts.ValueAxis());
    yAxisRight.title.text = selectedParamsSecondary.length
      ? selectedParamsSecondary.join(", ")
      : "Secondary"; // Dynamically set Secondary Y-Axis title
    yAxisRight.renderer.opposite = true;
    yAxisRight.renderer.labels.template.fill = am4core.color("#ffffff");
    yAxisRight.renderer.labels.template.fontSize = 12;
    yAxisRight.extraMax = 0.1;
    yAxisRight.maxPrecision = 2;
    yAxisRight.title.fill = am4core.color("#ffffff");
    yAxisRight.title.fontSize = 12;
    yAxisRight.title.rotation = 270;
    yAxisRight.title.align = "center";
    yAxisRight.title.valign = "middle";

    // --- Add series from backend with full logging ---
    const addSeriesFromBackend = (dataArray, yAxis) => {
      const totalDataLog = [];

      dataArray.forEach(({ id, series }) => {
        series.forEach(({ param, values }) => {
          const lineSeries = chart.series.push(new am4charts.LineSeries());
          lineSeries.name = `${id} - ${param}`;
          lineSeries.dataFields.dateX = "date";
          lineSeries.dataFields.valueY = "value";
          lineSeries.yAxis = yAxis;
          lineSeries.strokeWidth = 2;
          lineSeries.fillOpacity = 0;
          series.tensionX = 0.8;

          lineSeries.tooltipText = `[bold]{name}[/]: {value}`;
          lineSeries.tooltip.pointerOrientation = "vertical";
          lineSeries.tooltip.getFillFromObject = false;
          lineSeries.tooltip.background.fill = am4core.color("#000");
          lineSeries.tooltip.label.fill = am4core.color("#fff");

          // Parse backend dates and log each value
          lineSeries.data = values.map((v) => {
            const rawTime = v.time;
            const replacedTime = rawTime.replace(" ", "T");
            const parsedDate = new Date(replacedTime);

            console.log(
              `Series: ${id} - ${param} | Backend: ${rawTime} | Replaced: ${replacedTime} | JS Date: ${parsedDate} | Value: ${v.value}`
            );

            totalDataLog.push({
              series: `${id} - ${param}`,
              backend: rawTime,
              replaced: replacedTime,
              jsDate: parsedDate,
              value: v.value,
            });

            return {
              date: parsedDate,
              value: v.value,
            };
          });
        });
      });

      // Total dataset table after processing all series
      console.table(totalDataLog);
    };

    addSeriesFromBackend(primaryChartData, yAxisLeft);
    addSeriesFromBackend(secondaryChartData, yAxisRight);

    // --- Cursor ---
    chart.cursor = new am4charts.XYCursor();
    chart.cursor.xAxis = xAxis;
    chart.cursor.behavior = "zoomX";
    chart.cursor.lineY.disabled = false;

    // --- Unified Tooltip ---
    chart.cursor.events.on("cursorpositionchanged", (event) => {
      const xDate = xAxis.positionToDate(event.target.xPosition);
      let tooltipContent = `[bold]${chart.dateFormatter.format(
        xDate,
        "yyyy-MM-dd HH:mm"
      )}[/]\n`;

      chart.series.each((series) => {
        if (!series.data.length) return;

        const closestPoint = series.data.reduce((prev, curr) =>
          Math.abs(curr.date - xDate) < Math.abs(prev.date - xDate)
            ? curr
            : prev
        );

        if (closestPoint && closestPoint.value != null) {
          tooltipContent += `${series.name}: ${closestPoint.value}\n`;
        }
      });

      chart.tooltip = new am4core.Tooltip();
      chart.tooltip.background.fill = am4core.color("#000");
      chart.tooltip.label.fill = am4core.color("#fff");
      chart.tooltipText = tooltipContent.trim();
    });

    // --- Legend ---
    chart.legend = new am4charts.Legend();
    chart.legend.labels.template.fill = am4core.color("#ffffff");

    return () => chart.dispose();
  }, [
    primaryChartData,
    secondaryChartData,
    selectedParamsPrimary,
    selectedParamsSecondary,
  ]); // Ensure effect runs when parameters change

  return (
    <div className="w-full flex flex-col gap-4 mt-4">
      {/* 🔹 Top Filters Section */}

      {/* Plant dropdown */}
      <div className="flex flex-wrap items-center gap-4 justify-end">
        <label className="mr-2">Plant:</label>
        <select
          value={selectedPlant}
          onChange={(e) => setSelectedPlant(e.target.value)}
          className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
        >
          <option value="">Select Plant</option>
          {plants.map((p, i) => (
            <option key={i} value={p}>
              {p.replace(/_/g, " ")}
            </option>
          ))}
        </select>

        {/* Date Picker */}
        <div className="flex items-center gap-2">
          <label>Interval:</label>
          <div className="text-[14px] relative inline-flex min-w-[180px]">
            <DatePicker
              selectsRange
              startDate={startDate}
              endDate={endDate}
              onChange={(update) => setDateRange(update)}
              dateFormat="yyyy-MM-dd"
              className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] w-[200px] text-white pr-8"
              popperPlacement="bottom-start"
              popperClassName="z-50"
            />
            <FaCalendarAlt className="absolute top-2 right-2 text-blue-500 pointer-events-none" />
          </div>
        </div>
        {/* Resolution dropdown */}
        <div className="flex items-center gap-2">
          <label>Resolution:</label>
          <select
            value={selectedResolution}
            onChange={(e) => setSelectedResolution(e.target.value)}
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[180px] text-[14px]"
          >
            <option value="">Select Resolution</option>
            {["5 Mins"].map((p, i) => (
              <option key={i} value={p}>
                {p.charAt(0).toUpperCase() + p.slice(1)} {/* Capitalize */}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 🔹 Primary Dropdowns DIV */}
      <div className="w-full flex gap-4 justify-end">
        {/* Primary Type + Dropdown */}
        <div className="flex items-center gap-2">
          <label>Primary:</label>
          <select
            value={primaryType}
            onChange={(e) => {
              setPrimaryType(e.target.value);
              if (e.target.value === "inverter") fetchInverters(selectedPlant);
              if (e.target.value === "mppt") fetchMppts(selectedPlant);
              if (e.target.value === "pv") fetchPvs(selectedPlant);
            }}
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[170px] text-[14px]"
          >
            <option value="">Select Primary</option>
            <option value="inverter">Inverter</option>
            <option value="mppt">MPPT</option>
            <option value="pv">PV</option>
          </select>

          {primaryType === "inverter" && (
            <>
              {/* Inverter select with enhanced checkboxes */}
              <Select
                isMulti
                isSearchable={true}
                // closeMenuOnSelect={false}
                options={inverterOptions}
                value={inverterOptions.filter((opt) =>
                  selectedInverter.includes(opt.value)
                )}
                onChange={(selected) =>
                  setSelectedInverterprimary(
                    selected ? selected.map((s) => s.value) : []
                  )
                }
                closeMenuOnSelect={false}
                className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[300px] text-[14px]"
                classNamePrefix="select"
                hideSelectedOptions={false}
                styles={{
                  control: (styles) => ({
                    ...styles,
                    backgroundColor: "#0D2D42",
                    borderColor: "#0D2D42",
                  }),
                  menu: (styles) => ({
                    ...styles,
                    backgroundColor: "#0D2D42",
                    color: "#ffffff",
                    borderRadius: "8px", // Rounded menu corners
                    boxShadow: "0px 4px 12px rgba(0, 0, 0, 0.3)", // Slight shadow for depth
                  }),
                  input: (styles) => ({
                    ...styles,
                    color: "#ffffff",
                  }),
                  multiValue: (styles) => ({
                    ...styles,
                    backgroundColor: "#074b7c",
                    color: "#ffffff",
                  }),
                  multiValueLabel: (styles) => ({
                    ...styles,
                    color: "#ffffff",
                  }),
                  multiValueRemove: (styles) => ({
                    ...styles,
                    color: "#ffffff",
                    ":hover": { backgroundColor: "#ff4d4d", color: "white" },
                  }),
                  singleValue: (styles) => ({
                    ...styles,
                    color: "#ffffff",
                  }),
                  option: (styles, state) => ({
                    ...styles,
                    backgroundColor: state.isSelected
                      ? "#074b7c"
                      : state.isFocused
                      ? "#145c9e"
                      : "#0D2D42",
                    color: "#ffffff",
                    fontWeight: state.isSelected ? "bold" : "normal", // make selected option bold
                    padding: "8px 12px", // Increase padding for better click area
                    borderRadius: "4px", // Rounded option corners
                  }),
                }}
                components={{
                  Option: (props) => {
                    const { data, innerRef, innerProps, isSelected } = props;
                    return (
                      <div
                        ref={innerRef}
                        {...innerProps}
                        className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                      >
                        {/* Custom checkbox style */}
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                        />
                        <label className="text-white text-[14px]">
                          {data.label}
                        </label>
                      </div>
                    );
                  },
                  MultiValue: () => null,
                  ValueContainer: ({ children, ...props }) => {
                    const selected = props.getValue();
                    const [input] = children;

                    if (selected.length === 0) {
                      return (
                        <components.ValueContainer {...props}>
                          {children}
                        </components.ValueContainer>
                      );
                    }

                    const firstLabel = selected[0].label;
                    const extraCount = selected.length - 1;

                    return (
                      <components.ValueContainer {...props}>
                        {input}
                        <span>{firstLabel}</span>
                        {extraCount > 0 && (
                          <span
                            style={{
                              marginLeft: "6px",
                              background: "#074b7c",
                              padding: "2px 6px",
                              borderRadius: "12px",
                              color: "white",
                              fontSize: "12px",
                            }}
                          >
                            +{extraCount}
                          </span>
                        )}
                      </components.ValueContainer>
                    );
                  },
                }}
              />

              {/* Parameters dropdown */}
              {selectedInverter.length > 0 &&
                (() => {
                  const inverter = inverterOptions.find(
                    (opt) => opt.value === selectedInverter[0]
                  );
                  const params = inverter?.inverterParams || {};
                  const paramOptions = Object.keys(params).map((k) => ({
                    value: k,
                    label: k,
                  }));

                  return (
                    <Select
                      isMulti
                      isSearchable={true}
                      closeMenuOnSelect={false}
                      options={paramOptions}
                      value={paramOptions.filter((opt) =>
                        selectedParamsPrimary.includes(opt.value)
                      )}
                      onChange={(selected) =>
                        setselectedParamsPrimary(
                          selected ? selected.map((s) => s.value) : []
                        )
                      }
                      className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[300px] text-[14px]"
                      classNamePrefix="select"
                      hideSelectedOptions={false}
                      styles={{
                        control: (styles) => ({
                          ...styles,
                          backgroundColor: "#0D2D42",
                          borderColor: "#0D2D42",
                        }),
                        menu: (styles) => ({
                          ...styles,
                          backgroundColor: "#0D2D42",
                          color: "#ffffff",
                        }),
                        input: (styles) => ({
                          ...styles,
                          color: "#ffffff",
                        }),
                        multiValue: (styles) => ({
                          ...styles,
                          backgroundColor: "#074b7c",
                          color: "#ffffff",
                        }),
                        multiValueLabel: (styles) => ({
                          ...styles,
                          color: "#ffffff",
                        }),
                        multiValueRemove: (styles) => ({
                          ...styles,
                          color: "#ffffff",
                          ":hover": {
                            backgroundColor: "#ff4d4d",
                            color: "white",
                          },
                        }),
                        singleValue: (styles) => ({
                          ...styles,
                          color: "#ffffff",
                        }),
                        option: (styles, state) => ({
                          ...styles,
                          backgroundColor: state.isSelected
                            ? "#074b7c"
                            : state.isFocused
                            ? "#145c9e"
                            : "#0D2D42",
                          color: "#ffffff",
                          padding: "8px 12px", // Increase padding for better click area
                          fontWeight: state.isSelected ? "bold" : "normal", // make selected option bold
                          borderRadius: "4px", // Rounded option corners
                        }),
                      }}
                      components={{
                        Option: (props) => {
                          const { data, innerRef, innerProps, isSelected } =
                            props;
                          return (
                            <div
                              ref={innerRef}
                              {...innerProps}
                              className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                            >
                              {/* Custom checkbox style */}
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                              />
                              <label className="text-white text-[14px]">
                                {data.label}
                              </label>
                            </div>
                          );
                        },
                        MultiValue: () => null,
                        ValueContainer: ({ children, ...props }) => {
                          const selected = props.getValue();
                          const [input] = children;

                          if (selected.length === 0) {
                            return (
                              <components.ValueContainer {...props}>
                                {children}
                              </components.ValueContainer>
                            );
                          }

                          const firstLabel = selected[0].label;
                          const extraCount = selected.length - 1;

                          return (
                            <components.ValueContainer {...props}>
                              {input}
                              <span>{firstLabel}</span>
                              {extraCount > 0 && (
                                <span
                                  style={{
                                    marginLeft: "6px",
                                    background: "#074b7c",
                                    padding: "2px 6px",
                                    borderRadius: "12px",
                                    color: "white",
                                    fontSize: "12px",
                                  }}
                                >
                                  +{extraCount}
                                </span>
                              )}
                            </components.ValueContainer>
                          );
                        },
                      }}
                    />
                  );
                })()}
            </>
          )}

          {primaryType === "mppt" && (
            <>
              {/* MPPT select with checkboxes */}
              <Select
                isMulti
                isSearchable={true}
                closeMenuOnSelect={false}
                options={mpptOptions}
                value={mpptOptions.filter((opt) =>
                  selectedMppt.includes(opt.value)
                )}
                onChange={(selected) => {
                  const values = selected ? selected.map((s) => s.value) : [];
                  console.log("New MPPT values:", values);
                  setSelectedMppt([...values]);
                }}
                className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[370px] text-[14px]"
                classNamePrefix="select"
                hideSelectedOptions={false}
                styles={{
                  control: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    borderColor: "#0D2D42",
                  }),
                  menu: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    color: "#ffffff",
                    borderRadius: "8px", // Rounded corners
                    boxShadow: "0px 4px 12px rgba(0, 0, 0, 0.3)", // Slight shadow
                  }),
                  multiValue: (provided) => ({
                    ...provided,
                    backgroundColor: "#074b7c",
                    color: "#ffffff",
                  }),
                  multiValueLabel: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  multiValueRemove: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                    ":hover": { backgroundColor: "#ff4d4d", color: "white" },
                  }),
                  singleValue: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  option: (provided, state) => ({
                    ...provided,
                    backgroundColor: state.isSelected
                      ? "#074b7c"
                      : state.isFocused
                      ? "#145c9e"
                      : "#0D2D42",
                    color: "#ffffff",
                    fontWeight: state.isSelected ? "bold" : "normal",
                    padding: "8px 12px", // More space around the checkbox
                    borderRadius: "4px", // Rounded option corners
                  }),
                }}
                components={{
                  Option: (props) => {
                    const { data, innerRef, innerProps, isSelected } = props;
                    return (
                      <div
                        ref={innerRef}
                        {...innerProps}
                        className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                      >
                        {/* Custom checkbox style */}
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                        />
                        <label className="text-white text-[14px]">
                          {data.label}
                        </label>
                      </div>
                    );
                  },
                  MultiValueContainer: ({ selectProps, data }) => {
                    const selected = selectProps.value || [];
                    const index = selected.findIndex(
                      (s) => s.value === data.value
                    );
                    const displayCount = 1;
                    if (index < displayCount) {
                      return (
                        <div className="flex items-center px-1 bg-[#074b7c] text-white rounded">
                          {data.label}
                        </div>
                      );
                    }
                    if (index === displayCount) {
                      return (
                        <div className="px-2 bg-[#074b7c] text-white rounded">
                          +{selected.length - displayCount}
                        </div>
                      );
                    }
                    return null;
                  },
                }}
              />

              {/* ✅ Combined Params dropdown (same as secondary) */}
              {selectedMppt.length > 0 &&
                (() => {
                  let combinedParams = [];
                  selectedMppt.forEach((mppt) => {
                    const selectedObj = mpptOptions.find(
                      (opt) => opt.value === mppt
                    );
                    const rawParams = selectedObj?.params ?? {};
                    if (Array.isArray(rawParams))
                      combinedParams.push(...rawParams);
                    else if (rawParams && typeof rawParams === "object")
                      combinedParams.push(...Object.keys(rawParams));
                  });

                  // Remove duplicates
                  combinedParams = [...new Set(combinedParams)];

                  const paramOptions = combinedParams.map((p) => ({
                    value: p,
                    label: p,
                  }));

                  return (
                    <div className="mt-2">
                      <Select
                        isMulti
                        isSearchable={true}
                        closeMenuOnSelect={false}
                        options={paramOptions}
                        value={paramOptions.filter((opt) =>
                          selectedParamsPrimary.includes(opt.value)
                        )}
                        onChange={(selected) =>
                          setselectedParamsPrimary(
                            selected ? selected.map((s) => s.value) : []
                          )
                        }
                        className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[300px] text-[14px]"
                        classNamePrefix="select"
                        hideSelectedOptions={false}
                        styles={{
                          control: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            borderColor: "#0D2D42",
                          }),
                          menu: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            color: "#ffffff",
                          }),
                          multiValue: (provided) => ({
                            ...provided,
                            backgroundColor: "#074b7c",
                            color: "#ffffff",
                          }),
                          multiValueLabel: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          multiValueRemove: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                            ":hover": {
                              backgroundColor: "#ff4d4d",
                              color: "white",
                            },
                          }),
                          singleValue: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          option: (provided, state) => ({
                            ...provided,
                            backgroundColor: state.isSelected
                              ? "#1165a0"
                              : state.isFocused
                              ? "#074b7c"
                              : "#0D2D42",
                            color: "#ffffff",
                            fontWeight: state.isSelected ? "bold" : "normal",
                          }),
                        }}
                        components={{
                          Option: (props) => {
                            const { data, innerRef, innerProps, isSelected } =
                              props;
                            return (
                              <div
                                ref={innerRef}
                                {...innerProps}
                                className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                              >
                                {/* Custom checkbox style */}
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                                />
                                <label className="text-white text-[14px]">
                                  {data.label}
                                </label>
                              </div>
                            );
                          },
                          MultiValue: () => null,
                          ValueContainer: ({ children, ...props }) => {
                            const selected = props.getValue();
                            const [input] = children;

                            if (selected.length === 0) {
                              return (
                                <components.ValueContainer {...props}>
                                  {children}
                                </components.ValueContainer>
                              );
                            }

                            const firstLabel = selected[0].label;
                            const extraCount = selected.length - 1;

                            return (
                              <components.ValueContainer {...props}>
                                {input}
                                <span>{firstLabel}</span>
                                {extraCount > 0 && (
                                  <span
                                    style={{
                                      marginLeft: "6px",
                                      background: "#074b7c",
                                      padding: "2px 6px",
                                      borderRadius: "12px",
                                      color: "white",
                                      fontSize: "12px",
                                    }}
                                  >
                                    +{extraCount}
                                  </span>
                                )}
                              </components.ValueContainer>
                            );
                          },
                        }}
                      />
                    </div>
                  );
                })()}
            </>
          )}

          {primaryType === "pv" && (
            <>
              {/* PV select with checkboxes */}
              <Select
                isMulti
                isSearchable={true}
                closeMenuOnSelect={false}
                options={pvOptions}
                value={pvOptions.filter((opt) =>
                  selectedPv.includes(opt.value)
                )}
                onChange={(selected) =>
                  setSelectedPv(selected ? selected.map((s) => s.value) : [])
                }
                className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[385px] text-[14px] mr-1"
                classNamePrefix="select"
                hideSelectedOptions={false}
                styles={{
                  control: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    borderColor: "#0D2D42",
                  }),
                  menu: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    color: "#ffffff",
                    borderRadius: "8px", // Rounded corners
                    boxShadow: "0px 4px 12px rgba(0, 0, 0, 0.3)", // Slight shadow
                  }),
                  multiValue: (provided) => ({
                    ...provided,
                    backgroundColor: "#074b7c",
                    color: "#ffffff",
                  }),
                  multiValueLabel: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  multiValueRemove: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                    ":hover": { backgroundColor: "#ff4d4d", color: "white" },
                  }),
                  singleValue: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  option: (provided, state) => ({
                    ...provided,
                    backgroundColor: state.isSelected
                      ? "#074b7c"
                      : state.isFocused
                      ? "#145c9e"
                      : "#0D2D42",
                    color: "#ffffff",
                    fontWeight: state.isSelected ? "bold" : "normal",
                    padding: "8px 12px", // More space around the checkbox
                    borderRadius: "4px", // Rounded option corners
                  }),
                }}
                components={{
                  Option: (props) => {
                    const { data, innerRef, innerProps, isSelected } = props;
                    return (
                      <div
                        ref={innerRef}
                        {...innerProps}
                        className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                      >
                        {/* Custom checkbox style */}
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                        />
                        <label className="text-white text-[14px]">
                          {data.label}
                        </label>
                      </div>
                    );
                  },
                  MultiValueContainer: ({ selectProps, data }) => {
                    const selected = selectProps.value || [];
                    const index = selected.findIndex(
                      (s) => s.value === data.value
                    );
                    const displayCount = 1; // show only first, rest as +N
                    if (index < displayCount) {
                      return (
                        <div className="flex items-center px-1 bg-[#074b7c] text-white rounded">
                          {data.label}
                        </div>
                      );
                    }
                    if (index === displayCount) {
                      return (
                        <div className="px-2 bg-[#074b7c] text-white rounded">
                          +{selected.length - displayCount}
                        </div>
                      );
                    }
                    return null;
                  },
                }}
              />

              {/* ✅ Combined Params dropdown (same as secondary) */}
              {selectedPv.length > 0 &&
                (() => {
                  let combinedParams = [];
                  selectedPv.forEach((pvValue) => {
                    const selectedObj = pvOptions.find(
                      (opt) => opt.value === pvValue
                    );
                    if (selectedObj?.params)
                      combinedParams.push(...selectedObj.params);
                  });

                  // Remove duplicates
                  combinedParams = [...new Set(combinedParams)];

                  const paramOptions = combinedParams.map((p) => ({
                    value: p,
                    label: p,
                  }));

                  return (
                    <div className="mt-2">
                      <Select
                        isMulti
                        isSearchable={true}
                        closeMenuOnSelect={false}
                        options={paramOptions}
                        value={paramOptions.filter((opt) =>
                          selectedParamsPrimary.includes(opt.value)
                        )}
                        onChange={(selected) =>
                          setselectedParamsPrimary(
                            selected ? selected.map((s) => s.value) : []
                          )
                        }
                        className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[250px] text-[14px] mr-1"
                        classNamePrefix="select"
                        hideSelectedOptions={false}
                        styles={{
                          control: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            borderColor: "#0D2D42",
                          }),
                          menu: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            color: "#ffffff",
                          }),
                          multiValue: (provided) => ({
                            ...provided,
                            backgroundColor: "#074b7c",
                            color: "#ffffff",
                          }),
                          multiValueLabel: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          multiValueRemove: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                            ":hover": {
                              backgroundColor: "#ff4d4d",
                              color: "white",
                            },
                          }),
                          singleValue: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          option: (provided, state) => ({
                            ...provided,
                            backgroundColor: state.isSelected
                              ? "#1165a0"
                              : state.isFocused
                              ? "#074b7c"
                              : "#0D2D42",
                            color: "#ffffff",
                            fontWeight: state.isSelected ? "bold" : "normal",
                          }),
                        }}
                        components={{
                          Option: (props) => {
                            const { data, innerRef, innerProps, isSelected } =
                              props;
                            return (
                              <div
                                ref={innerRef}
                                {...innerProps}
                                className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                              >
                                {/* Custom checkbox style */}
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                                />
                                <label className="text-white text-[14px]">
                                  {data.label}
                                </label>
                              </div>
                            );
                          },
                          MultiValue: () => null,
                          ValueContainer: ({ children, ...props }) => {
                            const selected = props.getValue();
                            const [input] = children;

                            if (selected.length === 0) {
                              return (
                                <components.ValueContainer {...props}>
                                  {children}
                                </components.ValueContainer>
                              );
                            }

                            const firstLabel = selected[0].label;
                            const extraCount = selected.length - 1;

                            return (
                              <components.ValueContainer {...props}>
                                {input}
                                <span>{firstLabel}</span>
                                {extraCount > 0 && (
                                  <span
                                    style={{
                                      marginLeft: "6px",
                                      background: "#074b7c",
                                      padding: "2px 6px",
                                      borderRadius: "12px",
                                      color: "white",
                                      fontSize: "12px",
                                    }}
                                  >
                                    +{extraCount}
                                  </span>
                                )}
                              </components.ValueContainer>
                            );
                          },
                        }}
                      />
                    </div>
                  );
                })()}
            </>
          )}
        </div>
      </div>

      {/* 🔹 Secondary Dropdowns DIV */}
      <div className="flex gap-4 justify-between">
        {/* Secondary Type + Dropdown */}
        <div className="flex items-center gap-3 ml-auto">
          <label>Secondary:</label>
          <select
            value={secondaryType}
            onChange={(e) => {
              setSecondaryType(e.target.value);
              if (e.target.value === "inverter") fetchInverters(selectedPlant);
              if (e.target.value === "mppt") fetchMppts(selectedPlant);
              if (e.target.value === "pv") fetchPvs(selectedPlant);
            }}
            className="px-1 py-2 rounded-md bg-[#0D2D42] h-[32px] text-white w-[170px] text-[14px]"
          >
            <option value="">Select Secondary</option>
            <option value="inverter">Inverter</option>
            <option value="mppt">MPPT</option>
            <option value="pv">PV</option>
          </select>

          <>
            {/* ---------------- Secondary Inverter ---------------- */}
            {secondaryType === "inverter" && (
              <>
                {/* Inverter select with checkboxes */}
                <Select
                  isMulti
                  isSearchable={true}
                  closeMenuOnSelect={false}
                  options={inverterOptions}
                  value={inverterOptions.filter((opt) =>
                    selectedInverterSecondary.includes(opt.value)
                  )}
                  onChange={(selected) =>
                    setSelectedInverterSecondary(
                      selected ? selected.map((s) => s.value) : []
                    )
                  }
                  className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[300px] text-[14px]"
                  classNamePrefix="select"
                  hideSelectedOptions={false}
                  styles={{
                    control: (provided) => ({
                      ...provided,
                      backgroundColor: "#0D2D42",
                      borderColor: "#0D2D42",
                    }),
                    menu: (provided) => ({
                      ...provided,
                      backgroundColor: "#0D2D42",
                      color: "#ffffff",
                    }),
                    multiValue: (provided) => ({
                      ...provided,
                      backgroundColor: "#074b7c",
                      color: "#ffffff",
                    }),
                    multiValueLabel: (provided) => ({
                      ...provided,
                      color: "#ffffff",
                    }),
                    multiValueRemove: (provided) => ({
                      ...provided,
                      color: "#ffffff",
                      ":hover": {
                        backgroundColor: "#ff4d4d",
                        color: "white",
                      },
                    }),
                    singleValue: (provided) => ({
                      ...provided,
                      color: "#ffffff",
                    }),
                    option: (provided, state) => ({
                      ...provided,
                      backgroundColor: state.isSelected
                        ? "#1165a0"
                        : state.isFocused
                        ? "#074b7c"
                        : "#0D2D42",
                      color: "#ffffff",
                      fontWeight: state.isSelected ? "bold" : "normal",
                      padding: "8px 12px",
                      borderRadius: "4px", // Rounded option corners
                    }),
                  }}
                  components={{
                    Option: (props) => {
                      const { data, innerRef, innerProps, isSelected } = props;
                      return (
                        <div
                          ref={innerRef}
                          {...innerProps}
                          className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                        >
                          {/* Custom checkbox style */}
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                          />
                          <label className="text-white text-[14px]">
                            {data.label}
                          </label>
                        </div>
                      );
                    },
                    MultiValue: () => null,
                    ValueContainer: ({ children, ...props }) => {
                      const selected = props.getValue();
                      const [input] = children;

                      if (selected.length === 0) {
                        return (
                          <components.ValueContainer {...props}>
                            {children}
                          </components.ValueContainer>
                        );
                      }

                      const firstLabel = selected[0].label;
                      const extraCount = selected.length - 1;

                      return (
                        <components.ValueContainer {...props}>
                          {input}
                          <span>{firstLabel}</span>
                          {extraCount > 0 && (
                            <span
                              style={{
                                marginLeft: "6px",
                                background: "#074b7c",
                                padding: "2px 6px",
                                borderRadius: "12px",
                                color: "white",
                                fontSize: "12px",
                              }}
                            >
                              +{extraCount}
                            </span>
                          )}
                        </components.ValueContainer>
                      );
                    },
                  }}
                />

                {/* Parameters dropdown with checkboxes */}
                {selectedInverterSecondary.length > 0 &&
                  (() => {
                    const inverter = inverterOptions.find(
                      (opt) => opt.value === selectedInverterSecondary[0]
                    );
                    const params = inverter?.inverterParams || {};

                    const paramOptions = Object.keys(params).map((k) => ({
                      value: k,
                      label: k,
                    }));

                    return (
                      <Select
                        isMulti
                        options={paramOptions}
                        value={paramOptions.filter((opt) =>
                          selectedParamsSecondary.includes(opt.value)
                        )}
                        onChange={(selected) => {
                          // Update selectedParamsSecondary based on the new selection
                          const selectedValues = selected
                            ? selected.map((s) => s.value)
                            : [];
                          setSelectedParamsSecondary(selectedValues);
                        }}
                        className="rounded-md bg-[#0D2D42] h-[30px] text-white w-[300px] text-[14px] mr-1"
                        classNamePrefix="select"
                        hideSelectedOptions={false}
                        styles={{
                          control: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            borderColor: "#0D2D42",
                          }),
                          menu: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            color: "#ffffff",
                          }),
                          multiValue: (provided) => ({
                            ...provided,
                            backgroundColor: "#074b7c",
                            color: "#ffffff",
                          }),
                          multiValueLabel: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          multiValueRemove: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                            ":hover": {
                              backgroundColor: "#ff4d4d",
                              color: "white",
                            },
                          }),
                          singleValue: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          option: (provided, state) => ({
                            ...provided,
                            backgroundColor: state.isSelected
                              ? "#1165a0"
                              : state.isFocused
                              ? "#074b7c"
                              : "#0D2D42",
                            color: "#ffffff",
                            fontWeight: state.isSelected ? "bold" : "normal",
                          }),
                        }}
                        components={{
                          Option: (props) => {
                            const { data, innerRef, innerProps, isSelected } =
                              props;
                            return (
                              <div
                                ref={innerRef}
                                {...innerProps}
                                className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                              >
                                {/* Custom checkbox style */}
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                                />
                                <label className="text-white text-[14px]">
                                  {data.label}
                                </label>
                              </div>
                            );
                          },
                          MultiValue: () => null,
                          ValueContainer: ({ children, ...props }) => {
                            const selected = props.getValue();
                            const [input] = children;

                            if (selected.length === 0) {
                              return (
                                <components.ValueContainer {...props}>
                                  {children}
                                </components.ValueContainer>
                              );
                            }

                            const firstLabel = selected[0].label;
                            const extraCount = selected.length - 1;

                            return (
                              <components.ValueContainer {...props}>
                                {input}
                                <span>{firstLabel}</span>
                                {extraCount > 0 && (
                                  <span
                                    style={{
                                      marginLeft: "6px",
                                      background: "#074b7c",
                                      padding: "2px 6px",
                                      borderRadius: "12px",
                                      color: "white",
                                      fontSize: "12px",
                                    }}
                                  >
                                    +{extraCount}
                                  </span>
                                )}
                              </components.ValueContainer>
                            );
                          },
                        }}
                      />
                    );
                  })()}
              </>
            )}
          </>

          {secondaryType === "mppt" && (
            <>
              {/* MPPT select with checkboxes */}
              <Select
                isMulti
                isSearchable={true}
                closeMenuOnSelect={false}
                options={mpptOptions}
                value={mpptOptions.filter((opt) =>
                  selectedMpptSecondary.includes(opt.value)
                )}
                onChange={(selected) =>
                  setSelectedMpptSecondary(
                    selected ? selected.map((s) => s.value) : []
                  )
                }
                className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[370px] text-[14px]" // made it a little wider
                classNamePrefix="select"
                hideSelectedOptions={false}
                styles={{
                  control: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    borderColor: "#0D2D42",
                  }),
                  menu: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    color: "#ffffff",
                  }),
                  multiValue: (provided) => ({
                    ...provided,
                    backgroundColor: "#074b7c",
                    color: "#ffffff",
                  }),
                  multiValueLabel: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  multiValueRemove: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                    ":hover": { backgroundColor: "#ff4d4d", color: "white" },
                  }),
                  singleValue: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  option: (provided, state) => ({
                    ...provided,
                    backgroundColor: state.isSelected
                      ? "#1165a0"
                      : state.isFocused
                      ? "#074b7c"
                      : "#0D2D42",
                    color: "#ffffff",
                  }),
                }}
                components={{
                  Option: (props) => {
                    const { data, innerRef, innerProps, isSelected } = props;
                    return (
                      <div
                        ref={innerRef}
                        {...innerProps}
                        className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                      >
                        {/* Custom checkbox style */}
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                        />
                        <label className="text-white text-[14px]">
                          {data.label}
                        </label>
                      </div>
                    );
                  },
                  MultiValueContainer: ({ selectProps, data }) => {
                    const selected = selectProps.value || [];
                    const index = selected.findIndex(
                      (s) => s.value === data.value
                    );
                    const displayCount = 1; // show only first, rest as +N
                    if (index < displayCount) {
                      return (
                        <div className="flex items-center px-1 bg-[#074b7c] text-white rounded">
                          {data.label}
                        </div>
                      );
                    }
                    if (index === displayCount) {
                      return (
                        <div className="px-2 bg-[#074b7c] text-white rounded">
                          +{selected.length - displayCount}
                        </div>
                      );
                    }
                    return null;
                  },
                }}
              />

              {/* Combined Parameters dropdown with checkboxes */}
              {selectedMpptSecondary.length > 0 &&
                (() => {
                  // Combine all params from selected MPPTs
                  let combinedParams = [];
                  selectedMpptSecondary.forEach((mppt) => {
                    const selectedObj = mpptOptions.find(
                      (opt) => opt.value === mppt
                    );
                    const rawParams = selectedObj?.params ?? {};
                    if (Array.isArray(rawParams))
                      combinedParams.push(...rawParams);
                    else if (rawParams && typeof rawParams === "object")
                      combinedParams.push(...Object.keys(rawParams));
                  });

                  // Remove duplicates
                  combinedParams = [...new Set(combinedParams)];

                  const paramOptions = combinedParams.map((p) => ({
                    value: p,
                    label: p, // Only param name
                  }));

                  return (
                    <Select
                      isMulti
                      isSearchable={true}
                      closeMenuOnSelect={false}
                      options={paramOptions}
                      value={paramOptions.filter((opt) =>
                        selectedParamsSecondary.includes(opt.value)
                      )}
                      onChange={(selected) =>
                        setSelectedParamsSecondary(
                          selected ? selected.map((s) => s.value) : []
                        )
                      }
                      className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[300px] text-[14px]"
                      classNamePrefix="select"
                      styles={{
                        control: (provided) => ({
                          ...provided,
                          backgroundColor: "#0D2D42",
                          borderColor: "#0D2D42",
                        }),
                        menu: (provided) => ({
                          ...provided,
                          backgroundColor: "#0D2D42",
                          color: "#ffffff",
                        }),
                        multiValue: (provided) => ({
                          ...provided,
                          backgroundColor: "#074b7c",
                          color: "#ffffff",
                        }),
                        multiValueLabel: (provided) => ({
                          ...provided,
                          color: "#ffffff",
                        }),
                        multiValueRemove: (provided) => ({
                          ...provided,
                          color: "#ffffff",
                          ":hover": {
                            backgroundColor: "#ff4d4d",
                            color: "white",
                          },
                        }),
                        singleValue: (provided) => ({
                          ...provided,
                          color: "#ffffff",
                        }),
                        option: (provided, state) => {
                          const isSelected =
                            selectedMpptParamsSecondary.includes(state.value);
                          return {
                            ...provided,
                            backgroundColor: isSelected
                              ? "#145A8D" // highlight already selected
                              : state.isFocused
                              ? "#074b7c"
                              : "#0D2D42",
                            color: "#ffffff",
                          };
                        },
                      }}
                      components={{
                        Option: (props) => {
                          const { data, innerRef, innerProps, isSelected } =
                            props;
                          return (
                            <div
                              ref={innerRef}
                              {...innerProps}
                              className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                              />
                              <label className="text-white text-[14px]">
                                {data.label}
                              </label>
                            </div>
                          );
                        },
                      }}
                    />
                  );
                })()}
            </>
          )}

          {secondaryType === "pv" && (
            <>
              {/* PV select with checkboxes */}
              <Select
                isMulti
                isSearchable={true}
                closeMenuOnSelect={false}
                options={pvOptions}
                value={pvOptions.filter((opt) =>
                  selectedPvSecondary.includes(opt.value)
                )}
                onChange={(selected) =>
                  setSelectedPvSecondary(
                    selected ? selected.map((s) => s.value) : []
                  )
                }
                className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[385px] text-[14px]"
                classNamePrefix="select"
                hideSelectedOptions={false}
                styles={{
                  control: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    borderColor: "#0D2D42",
                  }),
                  menu: (provided) => ({
                    ...provided,
                    backgroundColor: "#0D2D42",
                    color: "#ffffff",
                  }),
                  multiValue: (provided) => ({
                    ...provided,
                    backgroundColor: "#074b7c",
                    color: "#ffffff",
                  }),
                  multiValueLabel: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  multiValueRemove: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                    ":hover": { backgroundColor: "#ff4d4d", color: "white" },
                  }),
                  singleValue: (provided) => ({
                    ...provided,
                    color: "#ffffff",
                  }),
                  option: (provided, state) => ({
                    ...provided,
                    backgroundColor: state.isSelected
                      ? "#145A8D" // highlight selected options
                      : state.isFocused
                      ? "#074b7c"
                      : "#0D2D42",
                    color: "#ffffff",
                  }),
                }}
                components={{
                  Option: (props) => {
                    const { data, innerRef, innerProps, isSelected } = props;
                    return (
                      <div
                        ref={innerRef}
                        {...innerProps}
                        className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                      >
                        {/* Custom checkbox style */}
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                        />
                        <label className="text-white text-[14px]">
                          {data.label}
                        </label>
                      </div>
                    );
                  },
                  MultiValueContainer: ({ selectProps, data }) => {
                    const selected = selectProps.value || [];
                    const index = selected.findIndex(
                      (s) => s.value === data.value
                    );
                    const displayCount = 1; // show only first, rest as +N
                    if (index < displayCount) {
                      return (
                        <div className="flex items-center px-1 bg-[#074b7c] text-white rounded">
                          {data.label}
                        </div>
                      );
                    }
                    if (index === displayCount) {
                      return (
                        <div className="px-2 bg-[#074b7c] text-white rounded">
                          +{selected.length - displayCount}
                        </div>
                      );
                    }
                    return null;
                  },
                }}
              />

              {/* Single combined params dropdown with checkboxes */}
              {selectedPvSecondary.length > 0 &&
                (() => {
                  // Combine all params from selected PVs
                  let combinedParams = [];
                  selectedPvSecondary.forEach((pvValue) => {
                    const selectedObj = pvOptions.find(
                      (opt) => opt.value === pvValue
                    );
                    const rawParams = selectedObj?.params ?? [];
                    combinedParams.push(...rawParams);
                  });

                  // Remove duplicates
                  combinedParams = [...new Set(combinedParams)];

                  const paramOptions = combinedParams.map((p) => ({
                    value: p,
                    label: p, // Only param name
                  }));

                  return (
                    <div className="relative">
                      <Select
                        isMulti
                        isSearchable={true}
                        closeMenuOnSelect={false}
                        options={paramOptions}
                        value={paramOptions.filter((opt) =>
                          selectedParamsSecondary.includes(opt.value)
                        )}
                        onChange={(selected) =>
                          setSelectedParamsSecondary(
                            selected ? selected.map((s) => s.value) : []
                          )
                        }
                        className="rounded-md bg-[#0D2D42] h-[32px] text-white w-[250px] text-[14px] mr-1"
                        classNamePrefix="select"
                        styles={{
                          control: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            borderColor: "#0D2D42",
                          }),
                          menu: (provided) => ({
                            ...provided,
                            backgroundColor: "#0D2D42",
                            color: "#ffffff",
                          }),
                          multiValue: (provided) => ({
                            ...provided,
                            backgroundColor: "#074b7c",
                            color: "#ffffff",
                          }),
                          multiValueLabel: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          multiValueRemove: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                            ":hover": {
                              backgroundColor: "#ff4d4d",
                              color: "white",
                            },
                          }),
                          singleValue: (provided) => ({
                            ...provided,
                            color: "#ffffff",
                          }),
                          option: (provided, state) => ({
                            ...provided,
                            backgroundColor: state.isFocused
                              ? "#074b7c"
                              : "#0D2D42",
                            color: "#ffffff",
                          }),
                        }}
                        components={{
                          Option: (props) => {
                            const { data, innerRef, innerProps, isSelected } =
                              props;
                            return (
                              <div
                                ref={innerRef}
                                {...innerProps}
                                className="flex items-center p-2 rounded-lg cursor-pointer hover:bg-[#074b7c] transition-all"
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  className="mr-3 w-4 h-4 rounded-sm border-2 border-[#074b7c] bg-transparent checked:bg-[#074b7c] checked:border-[#074b7c] cursor-pointer transition-all"
                                />
                                <label className="text-white text-[14px]">
                                  {data.label}
                                </label>
                              </div>
                            );
                          },
                          MultiValue: () => null,
                          ValueContainer: ({ children, ...props }) => {
                            const selected = props.getValue();
                            const [input] = children;

                            if (selected.length === 0) {
                              return (
                                <components.ValueContainer {...props}>
                                  {children}
                                </components.ValueContainer>
                              );
                            }

                            const firstLabel = selected[0].label;
                            const extraCount = selected.length - 1;

                            return (
                              <components.ValueContainer {...props}>
                                {input}
                                <span>{firstLabel}</span>
                                {extraCount > 0 && (
                                  <span
                                    style={{
                                      marginLeft: "6px",
                                      background: "#074b7c",
                                      padding: "2px 6px",
                                      borderRadius: "12px",
                                      color: "white",
                                      fontSize: "12px",
                                    }}
                                  >
                                    +{extraCount}
                                  </span>
                                )}
                              </components.ValueContainer>
                            );
                          },
                        }}
                      />
                      {/* Extra number bubble */}
                      {selectedPvParamsSecondary.length > 2 && (
                        <span className="absolute top-[15px] right-15.5 bg-[#074b7c] text-white text-xs font-bold px-2 py-1 rounded">
                          +{selectedPvParamsSecondary.length - 2}
                        </span>
                      )}
                    </div>
                  );
                })()}
            </>
          )}
        </div>
      </div>
      {/* Generate Button */}

      <div className="flex justify-start items-center gap-2 ml-auto">
        {" "}
        {/* Align the button to the right */}
        <button
          onClick={handleGenerate}
          disabled={
            loading ||
            !selectedPlant ||
            !primaryType ||
            !startDate ||
            !endDate ||
            !selectedResolution ||
            // Primary axis is selected, but its parameters are not selected
            !(primaryType && selectedParamsPrimary.length) ||
            // If secondary axis is selected, then its parameters must be selected, otherwise allow generating the chart without it
            (secondaryType &&
              !(
                selectedInverterSecondary.length ||
                selectedMpptSecondary.length ||
                selectedPvSecondary.length
              ) &&
              !selectedParamsSecondary.length)
          }
          className={`px-4 py-1 rounded ${
            loading ||
            !selectedPlant ||
            !primaryType ||
            !startDate ||
            !endDate ||
            !selectedResolution ||
            !(primaryType && selectedParamsPrimary.length) ||
            (secondaryType &&
              !(
                selectedInverterSecondary.length ||
                selectedMpptSecondary.length ||
                selectedPvSecondary.length
              ) &&
              !selectedParamsSecondary.length)
              ? "bg-gray-400 cursor-not-allowed w-max"
              : "bg-blue-500 cursor-pointer text-white hover:bg-blue-600 transition w-max"
          }`}
        >
          Generate
        </button>
      </div>

      {/* 🔹 Chart Section */}
      <div
        id="main-section"
        className="w-full h-[78vh] pt-[10px] mt-[25px] !overflow-auto bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]"
      >
        {loading && (
          <div className="flex flex-col justify-center items-center h-full w-full">
            <div className="loader"></div>
            <p className="text-white mt-2 text-lg font-semibold">
              This action may take some time, please hold on...
            </p>
          </div>
        )}
        <div
          ref={chartRef}
          className={`w-full h-[90%] !mt-[40px] ${loading ? "hidden" : ""}`}
        />
      </div>
    </div>
  );
}
