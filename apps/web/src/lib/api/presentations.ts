// Presentations, slide designs, whiteboards, diagrams and the presenter.
import type {
  CourseDeck,
  CourseDesignView,
  OrganisationCourseDesign,
  SetOrganisationCourseDesignRequest,
  CreateDiagramRequest,
  CreatePresentationRequest,
  CreateWhiteboardRequest,
  Diagram,
  DiagramContent,
  DiagramFile,
  DiagramSummary,
  Presentation,
  PresentationSummary,
  PresentationVideoPromptRequest,
  PresenterSession,
  PresenterState,
  SaveSlideDesignRequest,
  SlideAssistantOutput,
  SlideAssistantRequest,
  SlideDesignChoices,
  SlideImage,
  SlideImageRequest,
  SlideScripts,
  SlideScriptsRequest,
  UpdateDiagramRequest,
  UpdatePresentationRequest,
  UpdateWhiteboardRequest,
  Whiteboard,
  WhiteboardSummary,
} from "@academy/contracts";
import { aiMade, download, post, put, request, uploadWithProgress } from "../api-core";

/** The presentations' calls. */
export const presentationsApi = {
  // ── Presentations ──
  presentations: (token: string) => request<{ presentations: PresentationSummary[] }>("/v1/presentations", { token }),
  presentation: (token: string, id: string) =>
    request<{ presentation: Presentation }>(`/v1/presentations/${id}`, { token }),
  createPresentation: (token: string, body: CreatePresentationRequest) =>
    post<{ presentation: Presentation }>("/v1/presentations", body, token),
  updatePresentation: (token: string, id: string, body: UpdatePresentationRequest) =>
    request<{ presentation: Presentation }>(`/v1/presentations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deletePresentation: (token: string, id: string) =>
    request<void>(`/v1/presentations/${id}`, { method: "DELETE", token }),
  slideDesigns: (token: string) => request<SlideDesignChoices>("/v1/slide-designs", { token }),
  setMySlideDesign: (token: string, design: string | null) =>
    put<SlideDesignChoices>("/v1/slide-designs/mine", { design }, token),
  setOrganisationSlideDesign: (token: string, design: string | null) =>
    put<SlideDesignChoices>("/v1/slide-designs/organisation", { design }, token),
  createSlideDesign: (token: string, body: SaveSlideDesignRequest) =>
    post<{ id: string; choices: SlideDesignChoices }>("/v1/slide-designs", body, token),
  saveSlideDesign: (token: string, id: string, body: SaveSlideDesignRequest) =>
    put<SlideDesignChoices>(`/v1/slide-designs/${id}`, body, token),
  deleteSlideDesign: (token: string, id: string) =>
    request<SlideDesignChoices>(`/v1/slide-designs/${id}`, { method: "DELETE", token }),
  /** A course's design (ADR 0590): what its lessons show, and choosing it. */
  courseDesign: (token: string, courseId: string) =>
    request<{ design: CourseDesignView }>(`/v1/courses/${courseId}/design`, { token }),
  setCourseDesign: (token: string, courseId: string, design: string | null) =>
    put<{ design: CourseDesignView }>(`/v1/courses/${courseId}/design`, { design }, token),
  /** A course's presentations against its design, and putting chosen ones under it (ADR 0595). */
  courseDecks: (token: string, courseId: string) =>
    request<{ presentations: CourseDeck[] }>(`/v1/courses/${courseId}/presentations/design`, { token }),
  applyCourseDesignToDecks: (token: string, courseId: string, presentationIds: string[]) =>
    post<{ presentations: CourseDeck[] }>(`/v1/courses/${courseId}/presentations/design`, { presentationIds }, token),
  organisationCourseDesign: (token: string) =>
    request<OrganisationCourseDesign>("/v1/organisation/course-design", { token }),
  setOrganisationCourseDesign: (token: string, body: SetOrganisationCourseDesignRequest) =>
    put<OrganisationCourseDesign>("/v1/organisation/course-design", body, token),
  uploadSlideDesignLogo: (token: string, image: Blob) =>
    uploadWithProgress<{ logo: string }>("/v1/slide-designs/logos", token, image, { method: "POST" }),
  uploadPresentationFile: (token: string, id: string, file: Blob, onProgress?: (f: number) => void, ai?: boolean) =>
    uploadWithProgress<{ presentation: Presentation }>(
      `/v1/presentations/${id}/file`,
      token,
      new Blob([file], { type: "application/pdf" }),
      { onProgress, method: "PUT", headers: aiMade(ai) },
    ),
  uploadPresentationImage: (token: string, id: string, image: Blob, ai?: boolean) =>
    uploadWithProgress<{ image: string; ai?: boolean }>(`/v1/presentations/${id}/images`, token, image, {
      method: "POST",
      headers: aiMade(ai),
    }),
  slideAssistant: (token: string, id: string, body: SlideAssistantRequest) =>
    post<SlideAssistantOutput>(`/v1/presentations/${id}/assistant`, body, token),
  generateSlideImage: (token: string, id: string, body: SlideImageRequest) =>
    // A lost response can follow a paid generation. A fresh request needs another explicit click.
    request<SlideImage>(`/v1/presentations/${id}/images/generate`, {
      method: "POST",
      body: JSON.stringify(body),
      token,
      retryNetwork: false,
    }),
  uploadPresentationMedia: (token: string, id: string, file: Blob, onProgress?: (f: number) => void, ai?: boolean) =>
    uploadWithProgress<{ file: string; kind: "audio" | "video"; ai?: boolean }>(
      `/v1/presentations/${id}/media`,
      token,
      file,
      { onProgress, method: "POST", headers: aiMade(ai) },
    ),

  // ── Whiteboards ──
  whiteboards: (token: string) => request<{ whiteboards: WhiteboardSummary[] }>("/v1/whiteboards", { token }),
  whiteboard: (token: string, id: string) => request<{ whiteboard: Whiteboard }>(`/v1/whiteboards/${id}`, { token }),
  createWhiteboard: (token: string, body: CreateWhiteboardRequest) =>
    post<{ whiteboard: Whiteboard }>("/v1/whiteboards", body, token),
  updateWhiteboard: (token: string, id: string, body: UpdateWhiteboardRequest) =>
    request<{ whiteboard: WhiteboardSummary }>(`/v1/whiteboards/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      token,
    }),
  deleteWhiteboard: (token: string, id: string) => request<void>(`/v1/whiteboards/${id}`, { method: "DELETE", token }),

  // ── Diagrams ──
  diagrams: (token: string) => request<{ diagrams: DiagramSummary[] }>("/v1/diagrams", { token }),
  diagram: (token: string, id: string) => request<{ diagram: Diagram }>(`/v1/diagrams/${id}`, { token }),
  createDiagram: (token: string, body: CreateDiagramRequest) => post<{ diagram: Diagram }>("/v1/diagrams", body, token),
  updateDiagram: (token: string, id: string, body: UpdateDiagramRequest) =>
    request<{ diagram: DiagramSummary }>(`/v1/diagrams/${id}`, { method: "PATCH", body: JSON.stringify(body), token }),
  deleteDiagram: (token: string, id: string) => request<void>(`/v1/diagrams/${id}`, { method: "DELETE", token }),
  diagramContent: (token: string) => request<{ content: DiagramContent[] }>("/v1/diagrams/content", { token }),
  /** Sends the file as it is; JSON or not, it travels as octet-stream with its type beside it. */
  uploadDiagramFile: (token: string, id: string, file: File, ai?: boolean) =>
    request<{ file: DiagramFile }>(`/v1/diagrams/${id}/files`, {
      method: "POST",
      body: file,
      token,
      headers: {
        "content-type": "application/octet-stream",
        "x-filename": encodeURIComponent(file.name),
        "x-file-type": file.type || "application/octet-stream",
        ...aiMade(ai),
      },
    }),
  diagramFile: (token: string, id: string, fileId: string) => download(`/v1/diagrams/${id}/files/${fileId}`, token),
  deleteDiagramFile: (token: string, id: string, fileId: string) =>
    request<void>(`/v1/diagrams/${id}/files/${fileId}`, { method: "DELETE", token }),
  presentationVideoPrompt: (token: string, id: string, body: PresentationVideoPromptRequest) =>
    post<{ prompt: string }>(`/v1/presentations/${id}/video/prompt`, body, token),
  slideScripts: (token: string, id: string, body: SlideScriptsRequest) =>
    post<SlideScripts>(`/v1/presentations/${id}/video/scripts`, body, token),
  presenterState: (token: string, presentationId: string) =>
    request<PresenterState>(`/v1/presentations/${presentationId}/presenter`, { token }),
  startPresenter: (token: string, presentationId: string) =>
    post<{ session: PresenterSession }>(`/v1/presentations/${presentationId}/presenter/sessions`, {}, token),
  endPresenter: (token: string, id: string) =>
    post<{ ok: true; seconds: number | null }>(`/v1/presenter-sessions/${id}/end`, {}, token),
};
