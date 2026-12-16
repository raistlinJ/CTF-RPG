import { readProject, writeProject } from "./project.mjs";
self.onmessage = async ({ data }) => {
  try {
    if (data.action === "load") {
      const project = await readProject(data.files);
      self.postMessage(
        { result: project },
        Object.values(project.media).map((b) => b.buffer),
      );
    } else {
      const bytes = writeProject(data.project, data.scenes, data.legacy, data.designs, data.library);
      self.postMessage({ result: bytes }, [bytes.buffer]);
    }
  } catch (error) {
    self.postMessage({ error: error.issues?.[0]?.message || error.message });
  }
};
