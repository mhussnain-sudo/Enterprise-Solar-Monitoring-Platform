"use client";

import dynamic from "next/dynamic";

const InverterTable = dynamic(() => import("@/components/AlerterTableInverter"), { ssr: false });

export default function SystemAlerter() {
    return (
        <div className="mt-[0px]">
             <div className="h-[85vh] ml-2 text-white overflow-hidden">
                <InverterTable />
            </div>
        </div>
    );
}