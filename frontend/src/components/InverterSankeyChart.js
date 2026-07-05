"use client";
import { useEffect, useState, useRef } from "react";
import * as am4core from "@amcharts/amcharts4/core";
import * as am4charts from "@amcharts/amcharts4/charts";
import moment from "moment";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FaCalendarAlt } from "react-icons/fa";
import config from "@/config";
export default function InverterSankeyChart() {
  const [selectedPlant, setSelectedPlant] = useState("Coca Cola Faisalabad");
  const [selectedInverter, setSelectedInverter] = useState("");
  const [inverterOptions, setInverterOptions] = useState([]);
  const baseUrl = config.BASE_URL;
  const [loading, setLoading] = useState(false);
  const [dateRange, setDateRange] = useState([
    moment().subtract(29, "days").toDate(),
    moment().subtract(1, "days").toDate(),
  ]);
  const hasFetchedInitialData = useRef(false);
  const [plantOptions, setPlantOptions] = useState([]);
  const fetchPlants = async () => {
    try {
      const response = await fetch(`${baseUrl}plantname/allplantslist`);
      if (!response.ok) throw new Error(await response.text());

      const data = await response.json();
      setPlantOptions(data);


    } catch (error) {
      console.error("❌ Error fetching plant list:", error);
    }
  };
  useEffect(() => {
    createChart();
    fetchPlants(); // ⬅️ NEW
  }, []);

  useEffect(() => {
    if (selectedInverter && !hasFetchedInitialData.current) {
      fetchSankeyData();                   // ✅ only on first load
      hasFetchedInitialData.current = true;
    }
  }, [selectedInverter]);

  useEffect(() => {
    if (selectedInverter && !hasFetchedInitialData.current) {
      fetchSankeyData();
      hasFetchedInitialData.current = true;
    }
  }, [selectedInverter]);
  useEffect(() => {
    if (selectedPlant) {
      fetchInverters(); // fetch new inverters when plant changes
    }
  }, [selectedPlant]);




  const fetchInverters = async () => {
    try {
      const response = await fetch(`${baseUrl}production/get-devices`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ station: selectedPlant }),
      });

      if (!response.ok) throw new Error(await response.text());

      const data = await response.json();
      setInverterOptions(data);

      if (data.length > 0) {
        setSelectedInverter(data[0].value);
      }

    } catch (error) {
      console.error("❌ Error fetching inverters:", error);
    }
  };

  const fetchSankeyData = async () => {
    if (!selectedPlant || !selectedInverter || !dateRange[0] || !dateRange[1]) {
      console.error("🚨 Missing required fields in API request");
      return;
    }

    setLoading(true); // Show loader before fetching data

    const payload = {
      Plant: selectedPlant,
      devId: selectedInverter,
      startDate: moment(dateRange[0]).format("YYYY-MM-DD"),
      endDate: moment(dateRange[1]).format("YYYY-MM-DD"),
    };

    console.log("📡 Sending API Request with Payload:", payload);

    try {
      const response = await fetch(`${baseUrl}production/sankey-data-mppts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) throw new Error(await response.text());

      const data = await response.json();
      updateChartData(data);
    } catch (error) {
      console.error("❌ Error fetching Sankey data:", error);
    } finally {
      setLoading(false); // Hide loader after data fetch
    }
  };

  const updateChartData = (sankeyData) => {
    if (!window.chart) return;

    // Step 1: Clean labels (remove [bold] and trim)
   const cleanedEdges = sankeyData.map(item => ({
  from: item.source.replace(/\[bold\]/g, "").trim(), // ✅ keep full label
  to: item.target.replace(/\[bold\]/g, "").trim(),   // ✅ keep full label
  value: item.value,
}));

    // Step 2: Build parent -> children map
    const childMap = {};
    const allNodes = new Set();

    cleanedEdges.forEach(({ from, to }) => {
      if (!childMap[from]) childMap[from] = [];
      childMap[from].push(to);
      allNodes.add(from);
      allNodes.add(to);
    });

    // Step 3: Sort function helpers
    // Sort MPPT nodes numerically (e.g., MPPT1 < MPPT2 < MPPT10)
    const sortMPPTs = (a, b) => {
      const numA = parseInt(a.match(/MPPT(\d+)/i)?.[1] || "0");
      const numB = parseInt(b.match(/MPPT(\d+)/i)?.[1] || "0");
      return numA - numB;
    };

    // Sort PV nodes numerically (e.g., pv1 < pv2 < pv10)
    const sortPVs = (a, b) => {
      const numA = parseInt(a.match(/pv(\d+)/i)?.[1] || "0");
      const numB = parseInt(b.match(/pv(\d+)/i)?.[1] || "0");
      return numA - numB;
    };

    // Step 4: Traverse in strict hierarchical sorted order:
    // Level 1: device(s)
    // Level 2: sorted MPPTs per device
    // Level 3: sorted PVs per MPPT

    const orderedEdges = [];
    const orderedNodes = new Set();
    const addedEdges = new Set(); // track unique edges

    for (const device of Object.keys(childMap)) {
      orderedNodes.add(device);

      const mppts = childMap[device].sort(sortMPPTs);

      for (const mppt of mppts) {
        orderedNodes.add(mppt);
        const edgeDeviceToMppt = cleanedEdges.find(e => e.from === device && e.to === mppt);

        const edgeKey1 = `${device}->${mppt}`;
        if (edgeDeviceToMppt && !addedEdges.has(edgeKey1)) {
          orderedEdges.push(edgeDeviceToMppt);
          addedEdges.add(edgeKey1);
        }

        const pvs = (childMap[mppt] || []).sort(sortPVs);

        for (const pv of pvs) {
          orderedNodes.add(pv);
          const edgeMpptToPv = cleanedEdges.find(e => e.from === mppt && e.to === pv);

          const edgeKey2 = `${mppt}->${pv}`;
          if (edgeMpptToPv && !addedEdges.has(edgeKey2)) {
            orderedEdges.push(edgeMpptToPv);
            addedEdges.add(edgeKey2);
          }
        }
      }
    }

    // Step 5: Set dynamic height for chart
    const chartDiv = document.getElementById("chartdiv");
    if (chartDiv) {
      const estimatedHeight = Math.max(500, orderedNodes.size * 40);
      chartDiv.style.height = `${estimatedHeight}px`;
    }

    // Step 6: Set chart data
    window.chart.data = orderedEdges;

    // Step 7: Set node sorting according to orderedNodes
    const nodeOrderArray = Array.from(orderedNodes);
    window.chart.events.once("datavalidated", () => {
      window.chart.nodes.each((node) => {
        const idx = nodeOrderArray.indexOf(node.name);
        node.sortIndex = idx !== -1 ? idx : 999;
      });

      window.chart.nodes.sort((a, b) => a.sortIndex - b.sortIndex);
    });
  };



  const createChart = () => {
    const chart = am4core.create("chartdiv", am4charts.SankeyDiagram);
    chart.logo.disabled = true;
    chart.padding(50, 120, 10, 10);

    chart.dataFields.fromName = "from";
    chart.dataFields.toName = "to";
    chart.dataFields.value = "value";
    chart.nodeWidth = 10;
    chart.nodePadding = 40;

    const linkTemplate = chart.links.template;
    linkTemplate.colorMode = "gradient";
    linkTemplate.fillOpacity = 0.75;
    linkTemplate.tooltipText = "{fromName} → {toName}: {value} KWh";

    const nodeTemplate = chart.nodes.template;
    //  nodeTemplate.nameLabel.label.text = "{name}\n{total} Kwh";
    nodeTemplate.nameLabel.label.wrap = true;
    nodeTemplate.nameLabel.label.fontSize = 14;
    nodeTemplate.stroke = am4core.color("#fff");
    nodeTemplate.strokeWidth = 2;
    nodeTemplate.nameLabel.label.fill = am4core.color("#ffffff");
    nodeTemplate.tooltipText = "{name}";

    window.chart = chart;
    addControls();
  };

  const addControls = () => {
    const controlsWrapper = document.getElementById("exportoptionsankeyinverter");
    controlsWrapper.innerHTML = "";

    const createButton = (svgPath, callback, tooltip) => {
      const button = document.createElement("button");
      button.style.backgroundColor = "transparent";
      button.style.border = "none";
      button.style.padding = "5px";
      button.style.cursor = "pointer";
      button.style.display = "inline-flex";
      button.style.justifyContent = "center";
      button.style.alignItems = "center";
      button.style.width = "30px";
      button.style.height = "30px";
      button.style.margin = "2px";
      button.title = tooltip; // Add tooltip

      button.innerHTML = `
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" 
                stroke-width="2" stroke-linecap="round" stroke-linejoin="round" 
                xmlns="http://www.w3.org/2000/svg">
                ${svgPath}
            </svg>
        `;

      button.addEventListener("click", callback);
      controlsWrapper.appendChild(button);
    };

    // Export as PNG
    createButton(
      `<path d="M12 2L19 9H14V15H10V9H5L12 2Z" />
   <rect x="4" y="17" width="16" height="4" rx="1" ry="1" />`,
      () => { if (window.chart) window.chart.exporting.export("png"); },
      "Export as PNG"
    );

    // Export as XLSX
    createButton(
      `<path d="M4 3h12l5 5v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
   <path d="M14 3v5h5M9 17l-3-3m0 0 3-3m-3 3h6" />`,
      () => { if (window.chart) window.chart.exporting.export("xlsx"); },
      "Export as XLSX"
    );

    createButton(
      `<path stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" 
      d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4" />`,
      () => {
        const chartElement = document.getElementById("chartdiv");
        if (!document.fullscreenElement) {
          chartElement.requestFullscreen().catch(err => {
            console.error("Error attempting to enable fullscreen mode:", err.message);
          });
        } else {
          document.exitFullscreen();
        }
      },
      "Toggle Fullscreen"
    );
  };
  return (
    <div className="p-2">
      {/* Controls */}
      <div className="flex justify-end space-x-4 mb-4 items-center">
        {/* Plant Selection */}
        <div className="flex items-center space-x-2">
          <label className="text-white">Plant:</label>
          <select
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
            value={selectedPlant}
            onChange={(e) => setSelectedPlant(e.target.value)}
          >
            <option value="" disabled>Select Plant</option>
            {plantOptions.map((plant) => (
              <option key={plant} value={plant}>
                {plant}
              </option>
            ))}
          </select>

        </div>

        {/* Inverter Selection */}
        <div className="flex items-center space-x-2">
          <label className="text-white">Inverter:</label>
          <select
            className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] text-white w-[200px] text-[14px]"
            value={selectedInverter}
            onChange={(e) => setSelectedInverter(e.target.value)}
          >
            <option value="" disabled>Select Inverter</option>
            {inverterOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {/* Datepicker */}
        <div className="flex items-center space-x-2">
          <label className="text-white">Interval:</label>
          <div className="text-[14px] relative inline-flex min-w-[180px]">
            <DatePicker
              selected={dateRange[0]}
              onChange={(dates) => dates && setDateRange(dates)}
              startDate={dateRange[0]}
              endDate={dateRange[1]}
              selectsRange
              className="px-2 py-1 rounded-md bg-[#0D2D42] h-[32px] w-[200px] text-white pr-8"
              dateFormat="dd-MM-yyyy"
            />
            <FaCalendarAlt className="absolute top-2 right-2 text-blue-500 pointer-events-none" />
          </div>
        </div>

        {/* Generate Button */}
        <button
          className={`px-4 py-1 rounded ${loading ? "bg-gray-400 cursor-not-allowed" : "bg-blue-500 cursor-pointer text-white hover:bg-blue-600 transition"
            } text-white transition`}
          onClick={() => {
            fetchSankeyData();
          }}

        >
          {loading ? "Loading..." : "Generate"}
        </button>
      </div>

      {/* Chart Container */}
      <div
        id="main-section"
        className="w-full h-[77vh] pt-[10px] mt-[25px] !overflow-auto bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]"
      >
        {loading && (
          <div className="flex justify-center items-center h-full w-full">
            <div className="loader"></div>
          </div>
        )}
        <div id="exportoptionsankeyinverter" className={`${loading ? "hidden" : ""}`} style={{ textAlign: "right", marginBottom: "-10px", marginRight: "10px", marginTop: "20px", zIndex: 999 }}></div>
        <div
          id="chartdiv"
          className={`w-full mt-[60px] ${loading ? "hidden" : ""}`}
          style={{ minHeight: "500px" }} // fallback minimum height
        ></div>

      </div>
    </div>
  );
}
