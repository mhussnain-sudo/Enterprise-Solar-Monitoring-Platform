"use client";

import dynamic from "next/dynamic";

const AvailabilityTable = dynamic(() => import("@/components/AvailabilityTable"), { ssr: false });

export default function SystemAlerter() {
    return (
        <div className="mt-[0px]">
            <div className="h-[85vh] ml-2 text-white overflow-hidden">
                <AvailabilityTable />
            </div>
        </div>
    );
}