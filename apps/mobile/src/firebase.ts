import { getAuth } from "@react-native-firebase/auth";
import { getFirestore } from "@react-native-firebase/firestore";

/** Same Firebase project as the web app (systemvigil-61416), configured from the native config files. */
export const auth = () => getAuth();
export const db = () => getFirestore();
