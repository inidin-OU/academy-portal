"use client";
import { useParams } from "next/navigation";
import { AttendancePanel } from "@/components/live-attendance";
export default function AttendancePage() {
  const { id } = useParams<{ id: string }>();
  return <AttendancePanel sessionId={id} />;
}
