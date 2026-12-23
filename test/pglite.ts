import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

/**
 * Postgres de teste sem Docker: PGlite (Postgres compilado para WASM) com pgvector, exposto por TCP.
 * O codigo de producao conecta com o driver `pg` de verdade, pela mesma DATABASE_URL.
 * Nao substitui um teste contra um servidor Postgres: nao ha TLS, e a concorrencia e multiplexada.
 */
export async function subirPostgresDeTeste(): Promise<{ url: string; parar: () => Promise<void> }> {
  const db = await PGlite.create({ extensions: { vector } });
  const servidor = new PGLiteSocketServer({ db, host: '127.0.0.1', port: 0, maxConnections: 10 });
  await servidor.start();
  return {
    url: `postgres://postgres@${servidor.getServerConn()}/postgres`,
    parar: async () => {
      await servidor.stop();
      await db.close();
    },
  };
}
