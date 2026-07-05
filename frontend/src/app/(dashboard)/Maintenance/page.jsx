"use client";
import React, { useState, useRef } from "react";
import SoilingMaintenance from "../../../components/soiling_maintenance";
import SuppressionMaintenance from "../../../components/suppression_maintenance";
import HardwareMaintenance from "../../../components/hardware_maintenance";



function page() {
  const [activeTab, setActiveTab] = useState("Soiling");
  return (
    <div style={{ fontFamily: "inter" }}>
      <div className="flex space-x-2 border-b border-gray-700 mb-6">
        <button
          className={`px-6 py-1 rounded-t-sm ${
            activeTab === "Suppression"
              ? "text-[#0073DA] bg-[#074C8A4F] border-2 border-[#074C8A]"
              : "text-white bg-[#2F333E]"
          }`}
          onClick={(e) => setActiveTab("Suppression")}
          // disabled={true}
          // aria-disabled={true}
        >
          Suppression
        </button>
        <button
          className={`px-6 py-1 cursor-pointer rounded-t-sm ${
            activeTab === "Soiling"
              ? " text-[#0073DA] bg-[#074C8A4F] border-2 border-[#074C8A]"
              : "text-white bg-[#2F333E]"
          }`}
          onClick={() => setActiveTab("Soiling")}
        >
          Soiling
        </button>

        <button
          className={`px-6 py-1 rounded-t-sm ${
            activeTab === "Hardware"
              ? "text-[#0073DA] bg-[#074C8A4F] border-2 border-[#074C8A]"
              : "text-white bg-[#2F333E]"
          }`}
          onClick={(e) => setActiveTab("Hardware")}
        >
          Hardware
        </button>

        <button
          className={`px-6 py-1 rounded-t-sm ${
            activeTab === "IV Curve"
              ? "text-[#0073DA] bg-[#074C8A4F] border-2 border-[#074C8A]"
              : "text-white bg-[#2F333E]"
          } opacity-50 cursor-not-allowed`}
          onClick={(e) => e.preventDefault()}
          disabled={true}
          aria-disabled={true}
        >
          IV Curve
        </button>
      </div>

      {activeTab === "Soiling" && (
        <SoilingMaintenance />
      )}

      {activeTab === "Suppression" && (
        <SuppressionMaintenance />
      )}

       {activeTab === "Hardware" && (
        <HardwareMaintenance />
      )}
    </div>
  );
}

export default page;
