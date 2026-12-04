import { useEffect, useRef, type ReactNode } from "react";

import { CloseIcon } from "./icons";

/**
 * Las pantallas que se abren encima de la aplicación: Ajustes y Ayuda.
 *
 * Es un `<dialog>` nativo: `showModal()` lo dibuja por encima de todo el documento y ya
 * trae el foco atrapado, el cierre con Escape y el `::backdrop`.
 *
 * **El contenido se monta al abrir y se desmonta al cerrar.** Es deliberado: Ajustes
 * tiene que releer la configuración cada vez que se abre, porque pudo cambiar por
 * afuera.
 */
export default function Modal({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Para lectores de pantalla: el diálogo no tiene título propio, lo pone el panel. */
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={label}
      // Escape y el clic en el fondo. Se previene el cierre nativo y se avisa hacia
      // arriba, para que el estado de React siga siendo el dueño de si está abierto.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // El clic en el `::backdrop` llega con el `<dialog>` como destino: adentro del
      // panel el destino es siempre otro nodo. El panel no tiene margen propio, así
      // que no hay ninguna franja del diálogo que se pueda tocar sin querer.
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="modal__panel">
        {children}
        <button
          type="button"
          className="iconbtn modal__close"
          aria-label="Cerrar"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </div>
    </dialog>
  );
}
