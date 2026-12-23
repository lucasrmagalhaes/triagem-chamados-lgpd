import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { ZodError } from 'zod';

const MENSAGEM_HTTP: Record<number, string> = {
  401: 'token ausente ou invalido',
  404: 'rota nao encontrada',
  413: 'corpo grande demais',
  429: 'limite de requisicoes excedido',
};

/**
 * Nenhuma resposta de erro repete o corpo recebido: o texto do chamado pode ter dado pessoal.
 * Erro de dominio (4xx com `status`) devolve a propria mensagem. Erro inesperado vira 500
 * generico e o detalhe vai so para o log do servidor.
 */
@Catch()
export class FiltroErros implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const resposta = host.switchToHttp().getResponse<Response>();
    if (exception instanceof ZodError) {
      resposta.status(400).json({
        status: 400,
        mensagem: 'requisicao invalida',
        campos: [...new Set(exception.issues.map((issue) => issue.path.join('.') || 'parametro'))],
      });
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      resposta.status(status).json({ status, mensagem: MENSAGEM_HTTP[status] ?? 'requisicao recusada' });
      return;
    }
    const status = statusDe(exception);
    if (status >= 500) {
      console.error('erro nao tratado', exception);
      resposta.status(status).json({ status, mensagem: 'erro interno' });
      return;
    }
    const mensagem = exception instanceof Error ? exception.message : 'requisicao recusada';
    resposta.status(status).json({ status, mensagem });
  }
}

function statusDe(exception: unknown): number {
  if (typeof exception === 'object' && exception && 'status' in exception) {
    const status = Number((exception as { status: unknown }).status);
    if (status >= 400 && status < 600) return status;
  }
  return 500;
}
