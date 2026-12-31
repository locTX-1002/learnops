import styles from "./page-skeleton.module.css";

function Bone({ className }: { className: string }) {
  return <span className={`${styles.bone} ${className}`} aria-hidden="true" />;
}

export function ProfileSkeleton({ label }: { label?: string }) {
  return (
    <div className={styles.profile} role="status" aria-busy="true">
      {label && <span className="visually-hidden">{label}</span>}
      <Bone className={styles.titleLg} />
      <div className={styles.ticket}>
        <div className={styles.ticketMain}>
          <Bone className={styles.avatar} />
          <div className={styles.ticketText}>
            <Bone className={styles.lineLg} />
            <Bone className={styles.lineMd} />
            <Bone className={styles.lineSm} />
          </div>
        </div>
        <div className={styles.stub}>
          <Bone className={styles.statBox} />
          <Bone className={styles.statBox} />
        </div>
      </div>
      <div>
        <Bone className={styles.sectionTitle} />
        <div className={styles.courseList}>
          <Bone className={styles.courseRow} />
          <Bone className={styles.courseRow} />
        </div>
      </div>
      <Bone className={styles.heatmap} />
    </div>
  );
}

export function RoadmapDetailSkeleton({ label }: { label?: string }) {
  return (
    <div className={styles.roadmap} role="status" aria-busy="true">
      {label && <span className="visually-hidden">{label}</span>}
      <div className={styles.placeRow}>
        <Bone className={styles.lineSm} />
        <Bone className={styles.pill} />
      </div>
      <div className={styles.titleRow}>
        <Bone className={styles.titleLg} />
        <Bone className={styles.pill} />
      </div>
      <Bone className={styles.trackBand} />
      <div className={styles.editorGrid}>
        <div className={styles.weekLinks}>
          <Bone className={styles.lineMd} />
          <Bone className={styles.lineMd} />
          <Bone className={styles.lineMd} />
          <Bone className={styles.lineSm} />
        </div>
        <div className={styles.weekList}>
          <div className={styles.weekBlock}>
            <Bone className={styles.lineLg} />
            <Bone className={styles.checkRow} />
            <Bone className={styles.checkRow} />
            <Bone className={styles.checkRow} />
          </div>
          <div className={styles.weekBlock}>
            <Bone className={styles.lineLg} />
            <Bone className={styles.checkRow} />
            <Bone className={styles.checkRow} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function NotesListSkeleton({ label, showHeader = true }: { label?: string; showHeader?: boolean }) {
  return (
    <div className={styles.notes} role="status" aria-busy="true">
      {label && <span className="visually-hidden">{label}</span>}
      {showHeader && (
        <>
          <div className={styles.notesHead}>
            <Bone className={styles.titleLg} />
            <Bone className={styles.buttonBox} />
          </div>
          <Bone className={styles.searchBox} />
        </>
      )}
      <div className={styles.noteRows}>
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className={styles.noteRow}>
            <Bone className={styles.lineLg} />
            <Bone className={styles.lineMd} />
            <Bone className={styles.lineSm} />
          </div>
        ))}
      </div>
    </div>
  );
}
