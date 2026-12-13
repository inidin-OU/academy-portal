"use client";
/**
 * A lesson's text as it is read (ADR 0556, 0592): its own picture above the text, or beside it on a wide screen and
 * above it on a phone, and the text in the course design. The lesson room and the editor's preview both show it so.
 */
import { StagePicture } from "@academy/contracts";
import { Markdown } from "@/components/markdown";
import { ProxiedImage } from "@/components/signed-in-media";
import { API_URL } from "@/lib/api-base";

/** The picture's frame: the design's corners, cropped to a calm band above the text, whole beside it. */
function Picture({ picture, side }: { picture: StagePicture; side: boolean }) {
  return (
    <figure className={side ? "lg:sticky lg:top-6" : ""}>
      <ProxiedImage
        src={`${API_URL}${picture.url}`}
        alt={picture.alt}
        markAi
        className={`w-full rounded-course object-cover ${side ? "max-h-80 lg:max-h-[70vh]" : "max-h-72 sm:max-h-96"}`}
      />
    </figure>
  );
}

/** The text `body` with the lesson's `picture` (as stored in its content, checked here), or the text alone. */
export function ReadingPage({ body, picture }: { body: string; picture?: unknown }) {
  const shown = StagePicture.safeParse(picture).data;
  const text = (
    <Markdown mascot className="min-w-0 break-words text-course-text">
      {body}
    </Markdown>
  );
  if (!shown) return text;
  if (shown.placement === "top")
    return (
      <div className="space-y-6">
        <Picture picture={shown} side={false} />
        {text}
      </div>
    );
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <div className="lg:order-2">
        <Picture picture={shown} side />
      </div>
      <div className="min-w-0 lg:order-1">{text}</div>
    </div>
  );
}
