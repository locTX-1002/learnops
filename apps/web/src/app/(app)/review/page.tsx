import { Suspense } from "react";
import { ReviewPage } from "@/features/review/review-page";

export default function Page() {
  return (
    <Suspense fallback={<div className="roadmap-loading" aria-busy="true" />}>
      <ReviewPage />
    </Suspense>
  );
}
