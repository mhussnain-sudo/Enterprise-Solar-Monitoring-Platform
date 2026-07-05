"use client";

import React, { useEffect, useState, useRef } from "react";
import dynamic from "next/dynamic";
import axios from "axios";
import moment from "moment";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { FaCalendarAlt } from "react-icons/fa";
import config from "@/config";
import html2canvas from "html2canvas";
import * as am4core from "@amcharts/amcharts4/core";
import * as am4charts from "@amcharts/amcharts4/charts";
import am4themes_animated from "@amcharts/amcharts4/themes/animated";
import * as XLSX from "xlsx";

const PowerChart = () => {
  const chartRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [option, setOption] = useState(1);
  const [selectedPlant, setSelectedPlant] = useState("Coca Cola Faisalabad");
  const [chartInstance, setChartInstance] = useState(null);
  const [plants, setPlants] = useState([]);
  const baseUrl = config.BASE_URL;
  const apiUrl = config.API_URL;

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

  const [dateRange, setDateRange] = useState([
    moment().subtract(30, "days").toDate(), // start: 14 din pehle
    moment().subtract(1, "days").toDate(), // end: kal
  ]);

  const fetchChartData = async (selectedOption) => {
    setLoading(true);
    try {
      const response = await axios.post(`${apiUrl}process`, {
        option: selectedOption,
        start_date: moment(dateRange[0]).format("YYYY-MM-DD"),
        end_date: moment(dateRange[1]).format("YYYY-MM-DD"),
        plant: selectedPlant,
      });

      if (selectedOption === 1) {
        await createChartOption1(response.data.plot_data);
      } else {
        await createChartOption2(response.data.chart_data);
      }
    } catch (err) {
      console.error("Error fetching chart data:", err);
    } finally {
      setLoading(false);
    }
  };

  const createChartOption1 = async (data) => {
    try {
      am4core.useTheme(am4themes_animated);
      if (!chartRef.current) return;
      if (chartInstance) chartInstance.dispose();

      const chart = am4core.create(chartRef.current, am4charts.XYChart);
      chart.logo.disabled = true;
      chart.preloader.disabled = true;

      chart.data = data.map((item) => ({
        timestamp: new Date(item.timestamp),
        // Add a formatted timestamp string in UTC so exports show the original GMT hour
        timestampFormatted: moment
          .utc(item.timestamp)
          .format("YYYY-MM-DD HH:mm"),
        actualPower: item.inverter_power,
        predictedPower: item["Predicted Power"],
        radiationIntensity: item.radiation_intensity,
        suppression: item.suppression, // Assuming the suppression value exists in your data
      }));

      // X Axis
      const dateAxis = chart.xAxes.push(new am4charts.DateAxis());
      dateAxis.baseInterval = { timeUnit: "hour", count: 1 };
      dateAxis.dateFormatter.dateFormat = "yyyy-MM-dd HH:mm";
      dateAxis.dateFormatter.utc = true;
      dateAxis.tooltipDateFormat = "yyyy-MM-dd HH:mm";
      dateAxis.renderer.labels.template.fill = am4core.color("white");
      dateAxis.renderer.labels.template.fontSize = 12;
      dateAxis.title.fontSize = 12;
      dateAxis.title.fill = am4core.color("white");
      dateAxis.renderer.grid.template.stroke = am4core.color("white");

      // Power Y Axis (Secondary)
      const powerAxis = chart.yAxes.push(new am4charts.ValueAxis());
      powerAxis.title.text = "Power (Kwh)";
      powerAxis.title.fill = am4core.color("white");
      powerAxis.title.fontSize = 12;
      powerAxis.renderer.labels.template.fill = am4core.color("white");
      powerAxis.renderer.labels.template.fontSize = 12;
      powerAxis.renderer.grid.template.stroke = am4core.color("white");
      powerAxis.renderer.opposite = true;
      powerAxis.numberFormatter = new am4core.NumberFormatter();
      powerAxis.numberFormatter.numberFormat = "#a";
      powerAxis.numberFormatter.bigNumberPrefixes = [
        { number: 1e3, suffix: "K" },
        { number: 1e6, suffix: "M" },
        { number: 1e9, suffix: "B" },
      ];

      // Radiation Y Axis
      const radiationAxis = chart.yAxes.push(new am4charts.ValueAxis());
      radiationAxis.title.text = "Radiation Intensity (W/m²)";
      radiationAxis.title.fill = am4core.color("white");
      radiationAxis.title.fontSize = 12;
      radiationAxis.renderer.labels.template.fill = am4core.color("white");
      radiationAxis.renderer.labels.template.fontSize = 12;
      radiationAxis.renderer.grid.template.stroke = am4core.color("white");
      radiationAxis.numberFormatter = new am4core.NumberFormatter();
      radiationAxis.numberFormatter.numberFormat = "#a";
      radiationAxis.numberFormatter.bigNumberPrefixes =
        powerAxis.numberFormatter.bigNumberPrefixes;

      // Suppression Series (New)
      // const suppressionSeries = chart.series.push(new am4charts.LineSeries());
      // suppressionSeries.name = "Suppression";
      // suppressionSeries.dataFields.valueY = "suppression";
      // suppressionSeries.dataFields.dateX = "timestamp";
      // suppressionSeries.yAxis = powerAxis;
      // suppressionSeries.stroke = am4core.color("#FF0000"); // Red for suppression
      // suppressionSeries.strokeWidth = 2;
      // suppressionSeries.tooltipText = "{name}: {valueY} %";
      // suppressionSeries.tooltip.label.fill = am4core.color("white");
      // suppressionSeries.tooltip.getFillFromObject = false;
      // suppressionSeries.tooltip.background.fill = suppressionSeries.stroke;
      // suppressionSeries.tooltip.background.stroke = suppressionSeries.stroke;
      // suppressionSeries.tooltip.label.fill = am4core.color("#FFFFFF");
      // const bullet3 = suppressionSeries.bullets.push(new am4charts.CircleBullet());
      // bullet3.circle.strokeWidth = 2;
      // bullet3.circle.radius = 4;
      // bullet3.circle.fill = suppressionSeries.stroke;
      // bullet3.circle.stroke = am4core.color("#ffffff");

      // Actual Power Series
      const actualPowerSeries = chart.series.push(new am4charts.LineSeries());
      actualPowerSeries.name = "Actual Power";
      actualPowerSeries.dataFields.valueY = "actualPower";
      actualPowerSeries.dataFields.dateX = "timestamp";
      actualPowerSeries.yAxis = powerAxis;
      actualPowerSeries.stroke = am4core.color("#e59866");
      actualPowerSeries.strokeWidth = 2;
      actualPowerSeries.tooltipText = "{name}: {valueY} Kwh";
      actualPowerSeries.tooltip.label.fill = am4core.color("white");
      actualPowerSeries.tooltip.getFillFromObject = false;
      actualPowerSeries.tooltip.background.fill = actualPowerSeries.stroke;
      actualPowerSeries.tooltip.background.stroke = actualPowerSeries.stroke;
      actualPowerSeries.tooltip.label.fill = am4core.color("#FFFFFF");
      const bullet1 = actualPowerSeries.bullets.push(
        new am4charts.CircleBullet()
      );
      bullet1.circle.strokeWidth = 1;
      bullet1.circle.radius = 2;
      bullet1.circle.fill = actualPowerSeries.stroke;
      bullet1.circle.stroke = am4core.color("#ffffff");

      // Predicted Power Series
      const predictedPowerSeries = chart.series.push(
        new am4charts.LineSeries()
      );
      predictedPowerSeries.name = "Predicted Power";
      predictedPowerSeries.dataFields.valueY = "predictedPower";
      predictedPowerSeries.dataFields.dateX = "timestamp";
      predictedPowerSeries.yAxis = powerAxis;
      predictedPowerSeries.stroke = am4core.color("#d5dbdb");
      predictedPowerSeries.strokeWidth = 4;
      predictedPowerSeries.strokeDasharray = "4,4";
      predictedPowerSeries.tooltipText = "{name}: {valueY} Kwh";
      predictedPowerSeries.tooltip.label.fill = am4core.color("white");
      predictedPowerSeries.tooltip.getFillFromObject = false;
      predictedPowerSeries.tooltip.background.fill =
        predictedPowerSeries.stroke;
      predictedPowerSeries.tooltip.background.stroke =
        predictedPowerSeries.stroke;
      predictedPowerSeries.tooltip.label.fill = am4core.color("#FFFFFF");

      // Radiation Series
      const radiationSeries = chart.series.push(new am4charts.LineSeries());
      radiationSeries.name = "Radiation Intensity";
      radiationSeries.dataFields.valueY = "radiationIntensity";
      radiationSeries.dataFields.dateX = "timestamp";
      radiationSeries.yAxis = radiationAxis;
      radiationSeries.stroke = am4core.color("#FFFF00");
      radiationSeries.strokeWidth = 2;
      radiationSeries.tooltipText = "{name}: {valueY} W/m²";
      radiationSeries.tooltip.label.fill = am4core.color("white");
      radiationSeries.tooltip.getFillFromObject = false;
      radiationSeries.tooltip.background.fill = radiationSeries.stroke;
      radiationSeries.tooltip.background.stroke = radiationSeries.stroke;
      radiationSeries.tooltip.label.fill = am4core.color("#FFFFFF");
      const bullet2 = radiationSeries.bullets.push(
        new am4charts.CircleBullet()
      );
      bullet2.circle.strokeWidth = 1;
      bullet2.circle.radius = 2;
      bullet2.circle.fill = radiationSeries.stroke;
      bullet2.circle.stroke = am4core.color("#ffffff");

      chart.legend = new am4charts.Legend();
      chart.legend.labels.template.fill = am4core.color("white");
      chart.cursor = new am4charts.XYCursor();
      chart.legend.fontSize = 12;

      setChartInstance(chart);
      addControls();
    } catch (error) {
      console.error("Error loading hourly chart:", error);
    }
  };

  const createChartOption2 = async (data) => {
    try {
      am4core.useTheme(am4themes_animated);
      if (!chartRef.current) return;
      if (chartInstance) chartInstance.dispose();

      const chart = am4core.create(chartRef.current, am4charts.XYChart);
      chart.logo.disabled = true;
      chart.preloader.disabled = true;

      const chartData = data.dates.map((date, index) => ({
        date: new Date(date),
        // Add a formatted date string in UTC for clearer exports
        dateFormatted: moment.utc(date).format("YYYY-MM-DD"),
        inverterPower: data.inverter_power[index],
        predictedPower: data.predicted_power[index],
        radiationIntensity: data.radiation_intensity[index],
        suppression: data.suppression[index], // Add suppression data here
      }));

      chart.data = chartData;

      const dateAxis = chart.xAxes.push(new am4charts.DateAxis());
      dateAxis.baseInterval = { timeUnit: "day", count: 1 };
      dateAxis.dateFormatter.dateFormat = "yyyy-MM-dd";
      dateAxis.renderer.labels.template.fill = am4core.color("white");
      dateAxis.renderer.labels.template.fontSize = 12;
      dateAxis.title.fontSize = 12;
      dateAxis.title.fill = am4core.color("white");
      dateAxis.renderer.grid.template.stroke = am4core.color("white");

      const powerAxis = chart.yAxes.push(new am4charts.ValueAxis());
      powerAxis.title.text = "Power (Kwh)";
      powerAxis.title.fill = am4core.color("white");
      powerAxis.title.fontSize = 12;
      powerAxis.renderer.labels.template.fill = am4core.color("white");
      powerAxis.renderer.labels.template.fontSize = 12;
      powerAxis.renderer.grid.template.stroke = am4core.color("white");
      powerAxis.renderer.opposite = true;
      powerAxis.numberFormatter = new am4core.NumberFormatter();
      powerAxis.numberFormatter.numberFormat = "#a";
      powerAxis.numberFormatter.bigNumberPrefixes = [
        { number: 1e3, suffix: "K" },
        { number: 1e6, suffix: "M" },
        { number: 1e9, suffix: "B" },
      ];

      const radiationAxis = chart.yAxes.push(new am4charts.ValueAxis());
      radiationAxis.title.text = "Radiation Intensity (W/m²)";
      radiationAxis.title.fill = am4core.color("white");
      radiationAxis.title.fontSize = 12;
      radiationAxis.renderer.labels.template.fill = am4core.color("white");
      radiationAxis.renderer.labels.template.fontSize = 12;
      radiationAxis.renderer.grid.template.stroke = am4core.color("white");
      radiationAxis.numberFormatter = new am4core.NumberFormatter();
      radiationAxis.numberFormatter.numberFormat = "#a";
      radiationAxis.numberFormatter.bigNumberPrefixes =
        powerAxis.numberFormatter.bigNumberPrefixes;

      // Suppression Series (New)
      // const suppressionSeries = chart.series.push(new am4charts.LineSeries());
      // suppressionSeries.name = "Suppression";
      // suppressionSeries.dataFields.valueY = "suppression";
      // suppressionSeries.dataFields.dateX = "date";
      // suppressionSeries.yAxis = powerAxis;
      // suppressionSeries.stroke = am4core.color("#FF0000"); // Red for suppression
      // suppressionSeries.strokeWidth = 2;
      // suppressionSeries.tooltipText = "{name}: {valueY} %";
      // suppressionSeries.tooltip.label.fill = am4core.color("white");
      // suppressionSeries.tooltip.getFillFromObject = false;
      // suppressionSeries.tooltip.background.fill = suppressionSeries.stroke;
      // suppressionSeries.tooltip.background.stroke = suppressionSeries.stroke;
      // suppressionSeries.tooltip.label.fill = am4core.color("#FFFFFF");
      // const bullet3 = suppressionSeries.bullets.push(new am4charts.CircleBullet());
      // bullet3.circle.strokeWidth = 2;
      // bullet3.circle.radius = 4;
      // bullet3.circle.fill = suppressionSeries.stroke;
      // bullet3.circle.stroke = am4core.color("#ffffff");

      // Actual Power Series
      const inverterPowerSeries = chart.series.push(new am4charts.LineSeries());
      inverterPowerSeries.name = "Actual Power";
      inverterPowerSeries.dataFields.dateX = "date";
      inverterPowerSeries.dataFields.valueY = "inverterPower";
      inverterPowerSeries.yAxis = powerAxis;
      inverterPowerSeries.stroke = am4core.color("#e59866");
      inverterPowerSeries.strokeWidth = 2;
      inverterPowerSeries.tooltipText = "{name}: {valueY} Kwh";
      inverterPowerSeries.tooltip.label.fill = am4core.color("white");
      inverterPowerSeries.tooltip.getFillFromObject = false;
      inverterPowerSeries.tooltip.background.fill = inverterPowerSeries.stroke;
      inverterPowerSeries.tooltip.background.stroke =
        inverterPowerSeries.stroke;
      inverterPowerSeries.tooltip.label.fill = am4core.color("#FFFFFF");
      const bullet1 = inverterPowerSeries.bullets.push(
        new am4charts.CircleBullet()
      );
      bullet1.circle.strokeWidth = 1;
      bullet1.circle.radius = 2;
      bullet1.circle.fill = inverterPowerSeries.stroke;
      bullet1.circle.stroke = am4core.color("#ffffff");

      // Predicted Power Series
      const predictedPowerSeries = chart.series.push(
        new am4charts.LineSeries()
      );
      predictedPowerSeries.name = "Predicted Power";
      predictedPowerSeries.dataFields.dateX = "date";
      predictedPowerSeries.dataFields.valueY = "predictedPower";
      predictedPowerSeries.yAxis = powerAxis;
      predictedPowerSeries.stroke = am4core.color("#d5dbdb");
      predictedPowerSeries.strokeDasharray = "4,4";
      predictedPowerSeries.strokeWidth = 4;
      predictedPowerSeries.tooltipText = "{name}: {valueY} Kwh";
      predictedPowerSeries.tooltip.label.fill = am4core.color("white");
      predictedPowerSeries.tooltip.getFillFromObject = false;
      predictedPowerSeries.tooltip.background.fill =
        predictedPowerSeries.stroke;
      predictedPowerSeries.tooltip.background.stroke =
        predictedPowerSeries.stroke;
      predictedPowerSeries.tooltip.label.fill = am4core.color("#FFFFFF");

      // Radiation Series
      const radiationSeries = chart.series.push(new am4charts.LineSeries());
      radiationSeries.name = "Radiation Intensity";
      radiationSeries.dataFields.dateX = "date";
      radiationSeries.dataFields.valueY = "radiationIntensity";
      radiationSeries.yAxis = radiationAxis;
      radiationSeries.stroke = am4core.color("#FFFF00");
      radiationSeries.strokeWidth = 2;
      radiationSeries.tooltipText = "{name}: {valueY} W/m²";
      radiationSeries.tooltip.label.fill = am4core.color("white");
      radiationSeries.tooltip.getFillFromObject = false;
      radiationSeries.tooltip.background.fill = radiationSeries.stroke;
      radiationSeries.tooltip.background.stroke = radiationSeries.stroke;
      radiationSeries.tooltip.label.fill = am4core.color("#FFFFFF");
      const bullet2 = radiationSeries.bullets.push(
        new am4charts.CircleBullet()
      );
      bullet2.circle.strokeWidth = 1;
      bullet2.circle.radius = 2;
      bullet2.circle.fill = radiationSeries.stroke;
      bullet2.circle.stroke = am4core.color("#ffffff");

      chart.legend = new am4charts.Legend();
      chart.legend.labels.template.fill = am4core.color("white");
      chart.cursor = new am4charts.XYCursor();
      chart.legend.fontSize = 12;

      setChartInstance(chart);
      addControls();
    } catch (error) {
      console.error("Error loading daily chart:", error);
    }
  };

  const addControls = () => {
    const controlsWrapper = document.getElementById("exportoptionpowergen");
    if (!controlsWrapper) return;

    controlsWrapper.innerHTML = ""; // Clear existing buttons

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
      button.title = tooltip;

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
      async () => {
        try {
          if (chartInstance?.exporting) {
            const imgData = await chartInstance.exporting.getImage("png");
            const link = document.createElement("a");
            link.href = imgData;
            link.download = "chart.png";
            link.click();
            return;
          }

          const chartElement =
            document.querySelector("#chartdiv canvas") ||
            document.querySelector("#chartdiv svg") ||
            chartRef.current;

          if (!chartElement) {
            console.error("Chart element not found.");
            return;
          }

          await new Promise((resolve) => setTimeout(resolve, 500));

          const canvas = await html2canvas(chartElement, {
            backgroundColor: "#0d2d42",
            useCORS: true,
            scale: 2,
          });

          const dataUrl = canvas.toDataURL("image/png");
          const link = document.createElement("a");
          link.href = dataUrl;
          link.download = "chart.png";
          link.click();
        } catch (error) {
          console.error("Error exporting PNG:", error);
        }
      },
      "Export as PNG"
    );

    // Export as XLSX
    createButton(
      `<path d="M4 3h12l5 5v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
       <path d="M14 3v5h5M9 17l-3-3m0 0 3-3m-3 3h6" />`,
      () => {
        if (
          chartInstance &&
          chartInstance.data &&
          Array.isArray(chartInstance.data) &&
          chartInstance.data.length > 0
        ) {
          try {
            // Map data to ensure date/timestamp columns are exported as formatted strings
            const rawData = chartInstance.data;
            const dataToExport = rawData.map((row) => {
              const newRow = { ...row };
              if (newRow.timestamp) {
                // If timestamp is a Date object, format in UTC to preserve original GMT hour
                try {
                  newRow.timestamp = moment
                    .utc(newRow.timestamp)
                    .format("YYYY-MM-DD HH:mm");
                } catch (e) {
                  // fallback to string conversion
                  newRow.timestamp = String(newRow.timestamp);
                }
              }

              if (newRow.dateFormatted) {
                newRow.date = newRow.dateFormatted;
                delete newRow.dateFormatted;
              } else if (newRow.date) {
                try {
                  newRow.date = moment.utc(newRow.date).format("YYYY-MM-DD");
                } catch (e) {
                  newRow.date = String(newRow.date);
                }
              }

              // Clean up any remaining helper fields to avoid extra columns
              if (newRow.timestampFormatted) delete newRow.timestampFormatted;
              if (newRow.dateFormatted) delete newRow.dateFormatted;

              return newRow;
            });

            const ws = XLSX.utils.json_to_sheet(dataToExport);
            /* ✅ Auto Column Width + Text Center */
            const colWidths = [];

            const keys = Object.keys(dataToExport[0]);

            keys.forEach((key) => {
              const maxLength = Math.max(
                key.length,
                ...dataToExport.map((row) =>
                  row[key] ? String(row[key]).length : 0
                )
              );

              colWidths.push({ wch: maxLength + 2 }); // Auto width
            });

            ws['!cols'] = colWidths;

            // ✅ Center align all cells
            Object.keys(ws).forEach((cell) => {
              if (cell[0] === "!") return;
              if (!ws[cell].s) ws[cell].s = {};
              ws[cell].s.alignment = { horizontal: "center", vertical: "center" };
            });
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, "Power Generation");
            XLSX.writeFile(wb, `Power_Generation_${moment().format('YYYY-MM-DD')}.xlsx`);
          } catch (error) {
            console.error("Error exporting XLSX:", error);
          }
        } else {
          console.error("Chart data is undefined or not available.");
        }
      },
      "Export as XLSX"
    );

    // Fullscreen
    createButton(
      `<path stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"
         d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4" />`,
      () => {
        const el = document.getElementById("chartdiv");
        if (!document.fullscreenElement) {
          el.requestFullscreen().catch((err) => {
            console.error("Error attempting fullscreen:", err.message);
          });
        } else {
          document.exitFullscreen();
        }
      },
      "Toggle Fullscreen"
    );
  };

  // Re-attach controls when chartInstance changes
  useEffect(() => {
    addControls();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartInstance]);

  useEffect(() => {
    fetchChartData(option);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [option]);

  useEffect(() => {
    return () => {
      if (chartInstance) {
        chartInstance.dispose();
      }
    };
  }, [chartInstance]);

  return (
    <div className="p-2">
      <div className="flex justify-end space-x-4 mb-5 items-center">
        <div className="flex items-center space-x-2">
          <label className="text-white">Plant:</label>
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
          <label className="text-white">Interval:</label>
          <div className="text-[14px] relative inline-flex min-w-[180px]">
            <DatePicker
              selected={dateRange[0]}
              onChange={(dates) => dates && setDateRange(dates)}
              startDate={dateRange[0]}
              endDate={dateRange[1]}
              selectsRange
              className="px-2 py-1 rounded-md bg-[#0D2D42] h:[32px] w-[200px] text-white pr-8"
              dateFormat="dd-MM-yyyy"
            />
            <FaCalendarAlt className="absolute top-2 right-2 text-blue-500 pointer-events-none" />
          </div>
        </div>

        <button
          onClick={() => {
            fetchChartData(option);
          }}
          className={`px-4 py-1 rounded ${loading
            ? "bg-gray-400 cursor-not-allowed"
            : "bg-blue-500 cursor-pointer text-white hover:bg-blue-600 transition"
            }`}
        >
          {loading ? "Loading..." : "Generate"}
        </button>
      </div>

      <div
        id="main-section"
        className="w-full h-[40vh] pt-[10px] bg-[#0d2d42] p-5 rounded-lg mb-2 text-center shadow-[0px_0px_15px_rgba(0,136,255,0.7),_inset_0px_10px_15px_rgba(0,0,0,0.6)]"
      >
        <div className="flex justify-between items-center mb-2">
          <h2 className="text-left m-3 text-white font-bold text-[1vw]">
            POWER GENERATION
          </h2>
          <div
            className="flex items-center gap-3 mr-3 text-white"
            style={{ fontSize: "0.9vw" }}
          >
            <button
              onClick={() => setOption(1)}
              className={`${option === 1 ? "bg-[#BF4A63]" : "bg-[#a1838a]"
                } text-white text-[0.9vw] px-[10px] py-[5px] h-[35px] w-[80px] rounded-[5px] border-0 cursor-pointer`}
            >
              Hourly
            </button>
            <button
              onClick={() => setOption(2)}
              className={`${option === 2 ? "bg-[#BF4A63]" : "bg-[#a1838a]"
                } text-white text-[0.9vw] px-[10px] py-[5px] h-[35px] w-[80px] rounded-[5px] border-0 cursor-pointer`}
            >
              Daily
            </button>
          </div>
        </div>

        {loading && (
          <div className="flex flex-col justify-center items-center h-[30vh] w-full">
            <div className="loader"></div>
          </div>
        )}

        <div
          id="exportoptionpowergen"
          className={`${loading ? "hidden" : "text-right -mb-2.5 -mt-1 mr-2.5 z-[999]"
            }`}
        ></div>

        <div
          id="chartdiv"
          ref={chartRef}
          className={`w-full h-[30vh] ${loading ? "hidden" : ""}`}
        ></div>
      </div>
    </div>
  );
};

export default dynamic(() => Promise.resolve(PowerChart), { ssr: false });
