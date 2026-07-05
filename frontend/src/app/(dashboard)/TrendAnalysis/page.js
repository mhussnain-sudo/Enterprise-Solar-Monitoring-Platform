"use client";

import AnalysisSecondChart from "@/components/trend_analysis12";
import dynamic from "next/dynamic";

const ChartComponent = dynamic(() => import("@/components/trend_analysis"), {
  ssr: false,
});
const ChartComponent1 = dynamic(() => import("@/components/trend_analysis1"), {
  ssr: false,
});

export default function TrendAnalysis() {
  return (
    <div className="mt-[0px]">
      {/* <div className="ml-2 text-white overflow-hidden">
        <ChartComponent />
      </div>
      <br></br> */}
      {/*<div className="ml-2 text-white overflow-hidden">
        <ChartComponent1 />
      </div>
      <br></br> */}
      <div className="ml-2 text-white overflow-hidden">
        <AnalysisSecondChart />
      </div>
    </div>
  );
}
