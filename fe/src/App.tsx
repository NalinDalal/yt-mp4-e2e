import { useState, useEffect, useRef } from "react";

export default function App() {
  const [url, setUrl] = useState("");
  const [trim, setTrim] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [resolution, setResolution] = useState("720p");
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);

  const evtSourceRef = useRef(null);

  // Subscribe to SSE for progress updates
  useEffect(() => {
    if (!loading) return;

    if (!url) return;

    evtSourceRef.current = new EventSource(
      `http://localhost:8000/progress?url=${encodeURIComponent(url)}`,
    );

    evtSourceRef.current.onmessage = (event) => {
      const raw = event.data;
      const num = parseFloat(raw.replace("%", ""));
      if (!isNaN(num)) setProgress(num);
      else console.log("SSE message:", raw); // log any non-numeric progress
    };

    evtSourceRef.current.onerror = () => {
      evtSourceRef.current?.close();
    };

    return () => evtSourceRef.current?.close();
  }, [loading, url]);

  const handleDownload = async () => {
    if (!url) return alert("Enter YouTube URL");

    setLoading(true);
    setProgress(0);

    try {
      const res = await fetch("http://localhost:8000/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url,
          trim,
          start_time: start,
          end_time: end,
          resolution,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText);
      }

      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "video.mp4";
      a.click();
    } catch (err) {
      console.error(err);
      alert("Download failed: " + err.message);
    } finally {
      setLoading(false);
      setProgress(0);
      evtSourceRef.current?.close(); // close SSE when done
    }
  };

  return (
    <div
      style={{
        maxWidth: 600,
        margin: "50px auto",
        padding: 20,
        border: "1px solid #ccc",
        borderRadius: 8,
      }}
    >
      <h2 style={{ marginBottom: 20 }}>YouTube Downloader & Trimmer</h2>

      <input
        type="text"
        placeholder="YouTube URL"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        style={{
          width: "100%",
          padding: 8,
          marginBottom: 10,
          borderRadius: 4,
          border: "1px solid #ccc",
        }}
      />

      <label style={{ display: "block", marginBottom: 10 }}>
        <input type="checkbox" checked={trim} onChange={() => setTrim(!trim)} />{" "}
        Trim Video
      </label>

      {trim && (
        <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
          <input
            type="text"
            placeholder="Start (mm:ss)"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            style={{
              flex: 1,
              padding: 8,
              borderRadius: 4,
              border: "1px solid #ccc",
            }}
          />
          <input
            type="text"
            placeholder="End (mm:ss)"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            style={{
              flex: 1,
              padding: 8,
              borderRadius: 4,
              border: "1px solid #ccc",
            }}
          />
        </div>
      )}

      <div style={{ marginBottom: 10 }}>
        Resolution:{" "}
        <select
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          style={{ padding: 6, borderRadius: 4, border: "1px solid #ccc" }}
        >
          <option value="360p">360p</option>
          <option value="480p">480p</option>
          <option value="720p">720p</option>
          <option value="1080p">1080p</option>
        </select>
      </div>

      {loading && (
        <div
          style={{
            width: "100%",
            background: "#eee",
            height: 10,
            borderRadius: 5,
            marginBottom: 10,
          }}
        >
          <div
            style={{
              width: `${progress}%`,
              background: "#0070f3",
              height: "100%",
              borderRadius: 5,
              transition: "width 0.2s",
            }}
          />
        </div>
      )}

      <button
        onClick={handleDownload}
        disabled={loading}
        style={{
          width: "100%",
          padding: 10,
          background: "#0070f3",
          color: "#fff",
          border: "none",
          borderRadius: 4,
          cursor: loading ? "not-allowed" : "pointer",
        }}
      >
        {loading ? `Downloading... ${progress.toFixed(0)}%` : "Download"}
      </button>
    </div>
  );
}
