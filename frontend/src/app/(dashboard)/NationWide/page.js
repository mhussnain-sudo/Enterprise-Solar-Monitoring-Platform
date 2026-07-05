"use client";

import SankeyChart from "@/components/nationwide_sankey";

export default function SingleLineDiagram() {
  return (
    <div className="mt-[0px]">
      <div className="h-max w-full  text-white " id="main-section">
        <SankeyChart />
      </div>
    </div>
  );
}
