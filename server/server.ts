import { analytics, createApp, files, genie, jobs, server, type FilePolicy } from '@databricks/appkit';
import { z } from 'zod';

// Uploads go through the app's service principal (consented by the app owner).
// Users may list and add files, never delete or overwrite-by-delete.
const uploadOnly: FilePolicy = (action) => action === 'list' || action === 'upload' || action === 'mkdir';

createApp({
  plugins: [
    server(),
    analytics({ cache: { ttl: 300 } }),
    // Registers DATABRICKS_GENIE_SPACE_ID under the "default" alias; runs as the signed-in user.
    genie(),
    files({
      maxUploadSize: 50_000_000,
      volumes: {
        uploads: { policy: uploadOnly },
      },
    }),
    jobs({
      jobs: {
        default: {
          taskType: 'notebook',
          params: z.object({
            // Comma-separated /Volumes/... paths of the files just uploaded.
            file_paths: z.string().max(20_000),
          }),
        },
        // DATABRICKS_JOB_EMAIL: upload_from_mail. Mailbox, senders and subject keyword
        // are job parameters set on the job itself, so users can't change them from the app.
        email: {
          taskType: 'notebook',
          params: z.object({}).strict(),
        },
      },
    }),
  ],
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
