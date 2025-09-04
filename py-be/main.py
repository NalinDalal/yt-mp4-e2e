from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sse_starlette.sse import EventSourceResponse
from pydantic import BaseModel
from moviepy import VideoFileClip
import yt_dlp
import tempfile
import os
import asyncio
import threading

app = FastAPI()

# --- CORS ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],  # Only your frontend
    allow_credentials=True,
    allow_methods=["*"],  # GET, POST, OPTIONS
    allow_headers=["*"],
)

# --- Request Model ---
class DownloadRequest(BaseModel):
    url: str
    trim: bool = False
    start_time: str = None
    end_time: str = None
    resolution: str = "720p"

# --- SSE Progress Endpoint ---
@app.get("/progress")
async def progress(url: str):
    async def event_generator():
        loop = asyncio.get_event_loop()
        progress_queue = asyncio.Queue()

        # Hook for yt-dlp download progress
        def progress_hook(d):
            if d.get("status") == "downloading":
                percent = d.get("_percent_str", "0%").strip()
                loop.create_task(progress_queue.put(percent))

        ydl_opts = {
            "format": "best",
            "progress_hooks": [progress_hook],
            "quiet": True,
            "no_warnings": True,
        }

        # Download in separate thread
        def download():
            try:
                with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                    ydl.download([url])
            except Exception as e:
                loop.create_task(progress_queue.put(f"ERROR: {e}"))

        thread = threading.Thread(target=download)
        thread.start()

        # Yield progress updates
        while thread.is_alive() or not progress_queue.empty():
            try:
                percent = await asyncio.wait_for(progress_queue.get(), timeout=0.1)
                yield {"data": percent}
            except asyncio.TimeoutError:
                continue

    return EventSourceResponse(event_generator())

# --- Video Download & Streaming Endpoint ---
@app.post("/download")
async def download(req: DownloadRequest):
    try:
        # Temp file for download
        temp_file = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4")
        temp_file.close()  # Close so yt-dlp can write to it

        ydl_opts = {
            "format": f"bestvideo[height<={req.resolution[:-1]}]+bestaudio/best[height<={req.resolution[:-1]}]",
            "outtmpl": temp_file.name,
            "quiet": True,
            "no_warnings": True,
        }

        # Download video
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([req.url])

        file_path = temp_file.name

        # Trim video if requested
        if req.trim:
            if not req.start_time or not req.end_time:
                raise HTTPException(status_code=400, detail="Start and end times required for trim")
            
            video = VideoFileClip(file_path)
            # Convert mm:ss or hh:mm:ss to seconds
            def to_seconds(time_str):
                parts = list(map(int, time_str.split(":")))
                if len(parts) == 1:
                    return parts[0]
                elif len(parts) == 2:
                    return parts[0]*60 + parts[1]
                elif len(parts) == 3:
                    return parts[0]*3600 + parts[1]*60 + parts[2]
                else:
                    raise ValueError("Invalid time format")
            
            start_sec = to_seconds(req.start_time)
            end_sec = to_seconds(req.end_time)
            
            if start_sec >= end_sec or end_sec > video.duration:
                raise HTTPException(status_code=400, detail="Invalid trim times")
            
            trimmed_file = tempfile.NamedTemporaryFile(delete=False, suffix=".mp4").name
            video.subclip(start_sec, end_sec).write_videofile(trimmed_file, audio=True, audio_codec="aac")
            video.close()
            os.remove(file_path)
            file_path = trimmed_file

        filename = os.path.basename(file_path)

        # Stream file to frontend
        def iterfile():
            with open(file_path, "rb") as f:
                yield from f
            os.remove(file_path)

        return StreamingResponse(
            iterfile(),
            media_type="video/mp4",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

