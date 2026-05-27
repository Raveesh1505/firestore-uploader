import { FirestoreUploader } from "@/app/components/firestore-uploader";

export default function Home() {
  return (
    <div className="min-h-full bg-zinc-50 dark:bg-zinc-950">
      <FirestoreUploader />
    </div>
  );
}
