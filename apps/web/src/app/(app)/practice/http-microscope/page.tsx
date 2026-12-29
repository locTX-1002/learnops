import { Suspense } from "react";
import { HttpMicroscopePage } from "@/features/http-microscope/http-microscope-page";

export default function Page() {
  return (
    <Suspense>
      <HttpMicroscopePage />
    </Suspense>
  );
}
