import { useEffect, useState } from "react";
import { supabase } from "./lib/supabaseClient";

function App() {
  const [supabaseStatus, setSupabaseStatus] = useState("Checking Supabase connection...");

  useEffect(() => {
    const checkConnection = async () => {
      const { error } = await supabase.auth.getSession();
      if (error) {
        setSupabaseStatus(`Supabase error: ${error.message}`);
      } else {
        setSupabaseStatus("Supabase connected successfully!");
      }
    };

    checkConnection();
  }, []);

  return (
    <div>
      <h1>JALRAKSHAK</h1>
      <p>Groundwater Intelligence & Crisis Decision System</p>
      <p>Frontend is running successfully!</p>
      <p>{supabaseStatus}</p>
    </div>
  );
}

export default App;